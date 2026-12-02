import { Queue, Worker, JobsOptions } from 'bullmq';
import IORedis from 'ioredis';
import { PrismaClient, OutboxStatus } from '@prisma/client';
import { EVENT_TYPES, QUEUE_NAMES } from '@core/contracts';
import pino from 'pino';
import {
  recognizePayableFromFreightLoad,
  recognizePayableFromGoodsReceipt,
  recognizeReceivableFromShipment,
} from './finance-recognition';
import { createWorkflowWorker, recoverPendingTimersAndEscalations } from './workflow-worker';
import {
  ACCOUNTING_SOURCE_EVENTS,
  createAccountingWorker,
  recoverPendingAccountingIntegrations,
} from './accounting-worker';
import {
  FISCAL_SOURCE_EVENTS,
  createFiscalWorker,
  recoverPendingFiscalIntegrations,
} from './fiscal-worker';
import {
  createIntegrationsWorkers,
  recoverPendingWebhookDeliveries,
  shouldFanoutToIntegrations,
} from './integrations-worker';
import {
  createAnalyticsWorker,
  enqueueAnalyticsBootstrapIfNeeded,
  schedulePeriodicAnalyticsJobs,
  shouldFanoutToAnalytics,
} from './analytics-worker';
import { sweepControlPlaneLifecycle } from './control-plane-worker';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport:
    process.env.LOG_FORMAT === 'pretty'
      ? { target: 'pino-pretty', options: { colorize: true, singleLine: true } }
      : undefined,
});

const prisma = new PrismaClient();
const connection = new IORedis(process.env.REDIS_URL || 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
});

const defaultJobOpts: JobsOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 2000 },
  removeOnComplete: 100,
  removeOnFail: 200,
};

const outboxQueue = new Queue(QUEUE_NAMES.OUTBOX, { connection });
const auditQueue = new Queue(QUEUE_NAMES.AUDIT, { connection });
const maintenanceQueue = new Queue(QUEUE_NAMES.MAINTENANCE, { connection });
const financeQueue = new Queue(QUEUE_NAMES.FINANCE, { connection });
const workflowQueue = new Queue(QUEUE_NAMES.WORKFLOW, { connection });
const accountingQueue = new Queue(QUEUE_NAMES.ACCOUNTING, { connection });
const fiscalQueue = new Queue(QUEUE_NAMES.FISCAL, { connection });
const integrationsQueue = new Queue(QUEUE_NAMES.INTEGRATIONS, { connection });
const webhooksQueue = new Queue(QUEUE_NAMES.WEBHOOKS, { connection });
const analyticsQueue = new Queue(QUEUE_NAMES.ANALYTICS, { connection });

const FINANCE_SOURCE_EVENTS = new Set<string>([
  EVENT_TYPES.PURCHASING_PO_RECEIVED,
  EVENT_TYPES.FULFILLMENT_SHIPMENT_CONFIRMED,
  EVENT_TYPES.LOGISTICS_FREIGHT_COST_READY,
]);

function queueFor(eventType: string) {
  if (eventType === EVENT_TYPES.AUDIT_RECORDED) return auditQueue;
  if (eventType === EVENT_TYPES.DATA_MAINTENANCE) return maintenanceQueue;
  if (FINANCE_SOURCE_EVENTS.has(eventType)) return financeQueue;
  if (ACCOUNTING_SOURCE_EVENTS.has(eventType)) return accountingQueue;
  if (eventType.startsWith('workflow.')) return workflowQueue;
  return outboxQueue;
}

async function publishOutboxBatch() {
  const events = await prisma.outboxEvent.findMany({
    where: {
      status: { in: [OutboxStatus.PENDING, OutboxStatus.FAILED] },
      availableAt: { lte: new Date() },
      attempts: { lt: 8 },
    },
    orderBy: { createdAt: 'asc' },
    take: 50,
  });

  for (const event of events) {
    const claimed = await prisma.outboxEvent.updateMany({
      where: { id: event.id, status: { in: [OutboxStatus.PENDING, OutboxStatus.FAILED] } },
      data: { status: OutboxStatus.PROCESSING, attempts: { increment: 1 } },
    });
    if (claimed.count === 0) continue;

    try {
      const payloadData = {
        outboxId: event.id,
        eventType: event.eventType,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
        organizationId: event.organizationId,
        payload: event.payload,
        idempotencyKey: event.idempotencyKey,
      };
      const queue = queueFor(event.eventType);
      const jobId = event.idempotencyKey.replace(/:/g, '__');
      await queue.add(event.eventType, payloadData, { ...defaultJobOpts, jobId });

      if (FISCAL_SOURCE_EVENTS.has(event.eventType)) {
        await fiscalQueue.add(event.eventType, payloadData, {
          ...defaultJobOpts,
          jobId: `fiscal-evt__${event.id}`,
        });
      }

      if (shouldFanoutToIntegrations(event.eventType, event.organizationId)) {
        await integrationsQueue.add(event.eventType, payloadData, {
          ...defaultJobOpts,
          jobId: `int-fanout__${event.id}`,
        });
      }

      // Isolated non-blocking analytical fanout: failure or slowness here never blocks operational outbox
      if (shouldFanoutToAnalytics(event.eventType, event.organizationId)) {
        try {
          let timer: ReturnType<typeof setTimeout> | undefined;
          await Promise.race([
            analyticsQueue.add(event.eventType, payloadData, {
              ...defaultJobOpts,
              attempts: 3,
              jobId: `analytics-evt__${event.id}`,
            }),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error('Analytics enqueue timeout (1500ms)')), 1500);
            }),
          ]).finally(() => {
            if (timer) clearTimeout(timer);
          });
        } catch (analyticsErr) {
          logger.warn(
            { outboxId: event.id, err: analyticsErr instanceof Error ? analyticsErr.message : String(analyticsErr) },
            'Analytics fanout failed (non-blocking)',
          );
        }
      }

      await prisma.outboxEvent.update({
        where: { id: event.id },
        data: { status: OutboxStatus.PUBLISHED, publishedAt: new Date(), lastError: null },
      });
      logger.info({ outboxId: event.id, eventType: event.eventType }, 'Outbox published');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const nextAttempts = event.attempts + 1;
      await prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          status: nextAttempts >= 8 ? OutboxStatus.DEAD : OutboxStatus.FAILED,
          lastError: message,
          availableAt: new Date(Date.now() + Math.min(60_000, 2 ** nextAttempts * 1000)),
        },
      });
      logger.error({ outboxId: event.id, err: message }, 'Outbox publish failed');
    }
  }
}

async function handleFinanceJob(job: {
  id?: string;
  name: string;
  data: {
    aggregateId: string;
    eventType: string;
    payload?: { goodsReceiptId?: string; receiptId?: string; shipmentId?: string; loadId?: string };
  };
}) {
  const { eventType, aggregateId, payload } = job.data;
  if (eventType === EVENT_TYPES.PURCHASING_PO_RECEIVED) {
    // Event aggregate is the PO; receipt id is in payload.receiptId (idempotency keyed by receipt)
    const goodsReceiptId = payload?.receiptId || payload?.goodsReceiptId;
    if (!goodsReceiptId) {
      throw new Error(`Missing receiptId for PO received event (aggregate=${aggregateId})`);
    }
    const result = await recognizePayableFromGoodsReceipt(prisma, goodsReceiptId);
    logger.info({ jobId: job.id, eventType, goodsReceiptId, result }, 'Finance AP recognition');
    return result;
  }
  if (eventType === EVENT_TYPES.FULFILLMENT_SHIPMENT_CONFIRMED) {
    const shipmentId = payload?.shipmentId || aggregateId;
    const result = await recognizeReceivableFromShipment(prisma, shipmentId);
    logger.info({ jobId: job.id, eventType, shipmentId, result }, 'Finance AR recognition');
    return result;
  }
  if (eventType === EVENT_TYPES.LOGISTICS_FREIGHT_COST_READY) {
    const loadId = (payload as { loadId?: string } | undefined)?.loadId || aggregateId;
    const result = await recognizePayableFromFreightLoad(prisma, loadId);
    logger.info({ jobId: job.id, eventType, loadId, result }, 'Finance freight AP recognition');
    return result;
  }
  logger.info({ jobId: job.id, eventType }, 'Finance queue no-op');
  return { ok: true };
}

function createWorkers() {
  const auditWorker = new Worker(
    QUEUE_NAMES.AUDIT,
    async (job) => {
      logger.info(
        { jobId: job.id, idempotencyKey: job.data.idempotencyKey },
        'Processed audit event',
      );
      return { ok: true };
    },
    { connection, concurrency: Number(process.env.WORKER_CONCURRENCY || 5) },
  );

  const maintenanceWorker = new Worker(
    QUEUE_NAMES.MAINTENANCE,
    async (job) => {
      logger.info({ jobId: job.id }, 'Running maintenance job');
      const result = await prisma.session.updateMany({
        where: {
          status: 'REVOKED',
          revokedAt: { lt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
        },
        data: { status: 'EXPIRED' },
      });
      return { expiredSessions: result.count };
    },
    { connection },
  );

  const financeWorker = new Worker(
    QUEUE_NAMES.FINANCE,
    async (job) => handleFinanceJob(job),
    { connection, concurrency: Number(process.env.FINANCE_WORKER_CONCURRENCY || 3) },
  );

  const genericWorker = new Worker(
    QUEUE_NAMES.OUTBOX,
    async (job) => {
      logger.info({ jobId: job.id, eventType: job.name }, 'Processed generic outbox event');
      return { ok: true };
    },
    { connection },
  );

  const workflowWorker = createWorkflowWorker({
    prisma,
    connection,
    workflowQueue,
    defaultJobOpts,
    logger,
  });

  const accountingWorker = createAccountingWorker({
    prisma,
    connection,
    accountingQueue,
    defaultJobOpts,
    logger,
  });

  const fiscalWorker = createFiscalWorker({
    prisma,
    connection,
    fiscalQueue,
    defaultJobOpts,
    logger,
  });

  const { integrationsWorker, webhooksWorker } = createIntegrationsWorkers({
    prisma,
    connection,
    integrationsQueue,
    webhooksQueue,
    defaultJobOpts,
    logger,
  });

  const analyticsWorker = createAnalyticsWorker({
    prisma,
    connection,
    analyticsQueue,
    defaultJobOpts,
    logger,
  });

  for (const w of [
    auditWorker,
    maintenanceWorker,
    financeWorker,
    genericWorker,
    workflowWorker,
    accountingWorker,
    fiscalWorker,
    integrationsWorker,
    webhooksWorker,
    analyticsWorker,
  ]) {
    w.on('failed', (job, err) => {
      logger.error({ jobId: job?.id, err: err.message }, 'Job failed');
    });
  }

  return {
    auditWorker,
    maintenanceWorker,
    financeWorker,
    genericWorker,
    workflowWorker,
    accountingWorker,
    fiscalWorker,
    integrationsWorker,
    webhooksWorker,
    analyticsWorker,
  };
}

async function enqueueDemoMaintenance() {
  await prisma.outboxEvent.upsert({
    where: { idempotencyKey: 'maintenance:session-cleanup:bootstrap' },
    update: {},
    create: {
      eventType: EVENT_TYPES.DATA_MAINTENANCE,
      aggregateType: 'system',
      aggregateId: 'session-cleanup',
      payload: { task: 'expire_revoked_sessions' },
      idempotencyKey: 'maintenance:session-cleanup:bootstrap',
    },
  });
}

async function main() {
  logger.info('CORE worker starting');
  createWorkers();
  await enqueueDemoMaintenance();

  setInterval(() => {
    publishOutboxBatch().catch((err) => logger.error(err, 'Outbox poll error'));
  }, 3000);

  setInterval(() => {
    recoverPendingTimersAndEscalations({
      prisma,
      connection,
      workflowQueue,
      defaultJobOpts,
      logger,
    }).catch((err) => logger.error(err, 'Workflow recovery sweep error'));
  }, 5000);

  setInterval(() => {
    recoverPendingAccountingIntegrations({
      prisma,
      connection,
      accountingQueue,
      defaultJobOpts,
      logger,
    }).catch((err) => logger.error(err, 'Accounting recovery sweep error'));
  }, 10_000);

  setInterval(() => {
    recoverPendingFiscalIntegrations({
      prisma,
      connection,
      fiscalQueue,
      defaultJobOpts,
      logger,
    }).catch((err) => logger.error(err, 'Fiscal recovery sweep error'));
  }, 10_000);

  setInterval(() => {
    recoverPendingWebhookDeliveries({
      prisma,
      connection,
      integrationsQueue,
      webhooksQueue,
      defaultJobOpts,
      logger,
    }).catch((err) => logger.error(err, 'Integrations webhook recovery sweep error'));
  }, 10_000);

  await publishOutboxBatch();
  await recoverPendingTimersAndEscalations({
    prisma,
    connection,
    workflowQueue,
    defaultJobOpts,
    logger,
  });
  await recoverPendingAccountingIntegrations({
    prisma,
    connection,
    accountingQueue,
    defaultJobOpts,
    logger,
  });
  await recoverPendingFiscalIntegrations({
    prisma,
    connection,
    fiscalQueue,
    defaultJobOpts,
    logger,
  });
  await recoverPendingWebhookDeliveries({
    prisma,
    connection,
    integrationsQueue,
    webhooksQueue,
    defaultJobOpts,
    logger,
  });
  await enqueueAnalyticsBootstrapIfNeeded({
    prisma,
    connection,
    analyticsQueue,
    defaultJobOpts,
    logger,
  });
  setInterval(() => {
    schedulePeriodicAnalyticsJobs({
      prisma,
      connection,
      analyticsQueue,
      defaultJobOpts,
      logger,
    }).catch((err) => logger.warn(err, 'Analytics periodic schedule error'));
  }, 5 * 60_000);
  await sweepControlPlaneLifecycle(prisma, logger).catch((err) =>
    logger.warn(err, 'Initial Control Plane lifecycle sweep warning'),
  );
  setInterval(() => {
    sweepControlPlaneLifecycle(prisma, logger).catch((err) =>
      logger.warn(err, 'Control Plane lifecycle sweep warning'),
    );
  }, 60_000);
  logger.info('CORE worker ready');
}

main().catch(async (err) => {
  logger.error(err, 'Worker crashed');
  await prisma.$disconnect();
  process.exit(1);
});
