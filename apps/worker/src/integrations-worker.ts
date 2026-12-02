import { Queue, Worker, JobsOptions } from 'bullmq';
import IORedis from 'ioredis';
import { IntegrationDeliveryStatus, IntegrationWebhookStatus, PrismaClient } from '@prisma/client';
import { EVENT_TYPES, QUEUE_NAMES } from '@core/contracts';
import * as crypto from 'node:crypto';
import pino from 'pino';

export interface IntegrationsWorkerDeps {
  prisma: PrismaClient;
  connection: IORedis;
  integrationsQueue: Queue;
  webhooksQueue: Queue;
  defaultJobOpts: JobsOptions;
  logger: pino.Logger;
}

const NON_WEBHOOK_TRIGGER_EVENTS = new Set<string>([
  EVENT_TYPES.INTEGRATION_WEBHOOK_DELIVERY_SUCCEEDED,
  EVENT_TYPES.INTEGRATION_WEBHOOK_DELIVERY_FAILED,
  EVENT_TYPES.INTEGRATION_WEBHOOK_DLQ_MOVED,
  EVENT_TYPES.INTEGRATION_WEBHOOK_DISABLED,
]);

export function shouldFanoutToIntegrations(
  eventType: string,
  organizationId: string | null | undefined,
): boolean {
  return Boolean(organizationId) && !NON_WEBHOOK_TRIGGER_EVENTS.has(eventType);
}

function getApiBaseUrl(): string {
  return process.env.API_INTERNAL_URL || process.env.API_URL || 'http://127.0.0.1:3000';
}

function getWorkerHmacSecret(): string {
  const dedicated = (process.env.WORKER_INTERNAL_SECRET || '').trim();
  if (dedicated) {
    if (dedicated.length < 32) {
      throw new Error('WORKER_INTERNAL_SECRET must be at least 32 characters');
    }
    return dedicated;
  }
  const allowLegacy = process.env.WORKER_HMAC_LEGACY_FALLBACK === 'true';
  if (process.env.NODE_ENV === 'production' && !allowLegacy) {
    throw new Error(
      'WORKER_INTERNAL_SECRET is required in production for integrations worker internal API calls',
    );
  }
  const legacy = (process.env.JWT_ACCESS_SECRET || '').trim();
  if (!legacy) {
    throw new Error('WORKER_INTERNAL_SECRET is not configured for integrations worker');
  }
  return legacy;
}

function signWorkerSubject(subject: string): { ts: string; sig: string } {
  const ts = String(Date.now());
  const sig = crypto
    .createHmac('sha256', getWorkerHmacSecret())
    .update(`${ts}:${subject}`)
    .digest('hex');
  return { ts, sig };
}

async function postInternalApi(path: string, subject: string): Promise<unknown> {
  const { ts, sig } = signWorkerSubject(subject);
  const url = `${getApiBaseUrl()}${path}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-worker-ts': ts,
      'x-worker-sig': sig,
    },
    body: '{}',
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Integrations internal API call failed (${res.status}): ${txt}`);
  }
  return res.json();
}

export async function recoverPendingWebhookDeliveries(deps: IntegrationsWorkerDeps) {
  const dueDeliveries = await deps.prisma.integrationWebhookDelivery.findMany({
    where: {
      status: {
        in: [IntegrationDeliveryStatus.PENDING, IntegrationDeliveryStatus.RETRY_SCHEDULED],
      },
      nextAttemptAt: { lte: new Date() },
      endpoint: { status: IntegrationWebhookStatus.ACTIVE },
    },
    orderBy: [{ nextAttemptAt: 'asc' }],
    take: 50,
    select: { id: true, attemptCount: true, eventType: true },
  });

  for (const delivery of dueDeliveries) {
    await deps.webhooksQueue.add(
      delivery.eventType,
      { deliveryId: delivery.id },
      {
        ...deps.defaultJobOpts,
        attempts: 1, // Delivery retry/backoff is explicitly tracked in PostgreSQL + DLQ
        jobId: `wh-deliv__${delivery.id}__${delivery.attemptCount}`,
      },
    );
  }
}

export function createIntegrationsWorkers(deps: IntegrationsWorkerDeps) {
  const integrationsWorker = new Worker(
    QUEUE_NAMES.INTEGRATIONS,
    async (job) => {
      const { outboxId } = job.data as { outboxId?: string };
      if (!outboxId) return { skipped: true };

      const result = (await postInternalApi(
        `/api/v1/integrations/internal/fanout/${outboxId}`,
        outboxId,
      )) as { enqueued?: number; deliveryIds?: string[] };

      if (result.deliveryIds?.length) {
        for (const deliveryId of result.deliveryIds) {
          await deps.webhooksQueue.add(
            'webhook.deliver',
            { deliveryId },
            {
              ...deps.defaultJobOpts,
              attempts: 1,
              jobId: `wh-deliv__${deliveryId}__0`,
            },
          );
        }
      }
      deps.logger.info(
        { jobId: job.id, outboxId, enqueued: result.enqueued ?? 0 },
        'Integrations fanout processed',
      );
      return result;
    },
    {
      connection: deps.connection,
      concurrency: Number(process.env.INTEGRATIONS_WORKER_CONCURRENCY || 4),
    },
  );

  const webhooksWorker = new Worker(
    QUEUE_NAMES.WEBHOOKS,
    async (job) => {
      const { deliveryId } = job.data as { deliveryId?: string };
      if (!deliveryId) return { skipped: true };

      const result = await postInternalApi(
        `/api/v1/integrations/internal/deliver/${deliveryId}`,
        deliveryId,
      );
      deps.logger.info({ jobId: job.id, deliveryId }, 'Webhook delivery attempt executed');
      return result;
    },
    {
      connection: deps.connection,
      concurrency: Number(process.env.WEBHOOKS_WORKER_CONCURRENCY || 5),
    },
  );

  return { integrationsWorker, webhooksWorker };
}
