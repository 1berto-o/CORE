import { Queue, Worker, JobsOptions } from 'bullmq';
import IORedis from 'ioredis';
import { AccountingIntegrationStatus, OutboxStatus, PrismaClient } from '@prisma/client';
import { EVENT_TYPES, QUEUE_NAMES } from '@core/contracts';
import * as crypto from 'node:crypto';
import pino from 'pino';

export interface AccountingWorkerDeps {
  prisma: PrismaClient;
  connection: IORedis;
  accountingQueue: Queue;
  defaultJobOpts: JobsOptions;
  logger: pino.Logger;
}

export const ACCOUNTING_SOURCE_EVENTS = new Set<string>([
  EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED,
  EVENT_TYPES.FINANCE_RECEIVABLE_RECOGNIZED,
  EVENT_TYPES.FINANCE_PAYMENT_POSTED,
  EVENT_TYPES.FINANCE_RECEIPT_POSTED,
  EVENT_TYPES.FINANCE_TRANSFER_POSTED,
  EVENT_TYPES.FINANCE_REVERSAL_POSTED,
  EVENT_TYPES.INVENTORY_STOCK_RECEIVED,
  EVENT_TYPES.INVENTORY_STOCK_DISPATCHED,
  EVENT_TYPES.INVENTORY_STOCK_ADJUSTED,
  EVENT_TYPES.PRODUCTION_MATERIAL_ISSUED,
  EVENT_TYPES.PRODUCTION_FG_RECEIVED,
  EVENT_TYPES.LOGISTICS_REVERSE_RECEIVED,
]);

function getApiBaseUrl(): string {
  return process.env.API_INTERNAL_URL || process.env.API_URL || 'http://127.0.0.1:3000';
}

function signWorkerPayload(subject: string): { timestamp: string; signature: string } {
  const timestamp = String(Date.now());
  const secret = process.env.JWT_ACCESS_SECRET || '';
  if (!secret) {
    throw new Error('JWT_ACCESS_SECRET is not configured for accounting worker internal API calls');
  }
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}:${subject}`)
    .digest('hex');
  return { timestamp, signature };
}

async function postInternalAccountingEvent(outboxId: string): Promise<unknown> {
  const { timestamp, signature } = signWorkerPayload(outboxId);
  const url = `${getApiBaseUrl()}/api/v1/accounting/internal/process-event/${outboxId}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-worker-timestamp': timestamp,
      'x-worker-signature': signature,
    },
    body: '{}',
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Accounting internal API call failed (${res.status}): ${txt}`);
  }
  return res.json();
}

export async function recoverPendingAccountingIntegrations(deps: AccountingWorkerDeps) {
  const staleThreshold = new Date(Date.now() - 15_000);
  const recentWindow = new Date(Date.now() - 10 * 60_000);

  // 1. Recover integrations marked RETRY or stuck PENDING
  const pendingIntegrations = await deps.prisma.accountingIntegration.findMany({
    where: {
      OR: [
        { status: AccountingIntegrationStatus.RETRY },
        { status: AccountingIntegrationStatus.PENDING, createdAt: { lte: staleThreshold } },
      ],
    },
    orderBy: { createdAt: 'asc' },
    take: 50,
  });

  for (const item of pendingIntegrations) {
    const payloadObj = (item.payloadJson ?? {}) as Record<string, unknown>;
    const outboxId =
      typeof payloadObj.outboxEventId === 'string'
        ? payloadObj.outboxEventId
        : item.idempotencyKey.startsWith('acct-evt:')
          ? item.idempotencyKey.slice('acct-evt:'.length)
          : null;
    if (!outboxId) continue;

    await deps.accountingQueue.add(
      item.eventType,
      { outboxId, eventType: item.eventType },
      { ...deps.defaultJobOpts, jobId: `acct-retry__${item.id}__${item.attempts}` },
    );
  }

  // 2. Recover recently PUBLISHED accounting-eligible OutboxEvents missed during restart
  const recentEvents = await deps.prisma.outboxEvent.findMany({
    where: {
      status: OutboxStatus.PUBLISHED,
      eventType: { in: [...ACCOUNTING_SOURCE_EVENTS] },
      createdAt: { gte: recentWindow, lte: staleThreshold },
    },
    orderBy: { createdAt: 'asc' },
    take: 50,
  });

  if (recentEvents.length > 0) {
    const keys = recentEvents.map((e) => `acct-evt:${e.id}`);
    const existing = await deps.prisma.accountingIntegration.findMany({
      where: { idempotencyKey: { in: keys } },
      select: { idempotencyKey: true },
    });
    const existingKeys = new Set(existing.map((x) => x.idempotencyKey));

    for (const evt of recentEvents) {
      if (existingKeys.has(`acct-evt:${evt.id}`)) continue;
      await deps.accountingQueue.add(
        evt.eventType,
        {
          outboxId: evt.id,
          eventType: evt.eventType,
          aggregateType: evt.aggregateType,
          aggregateId: evt.aggregateId,
          organizationId: evt.organizationId,
          payload: evt.payload,
          idempotencyKey: evt.idempotencyKey,
        },
        { ...deps.defaultJobOpts, jobId: `acct-recover__${evt.id}` },
      );
    }
  }
}

export function createAccountingWorker(deps: AccountingWorkerDeps): Worker {
  const worker = new Worker(
    QUEUE_NAMES.ACCOUNTING,
    async (job) => {
      const data = (job.data || {}) as { outboxId?: string; eventType?: string };
      if (!data.outboxId) {
        deps.logger.warn({ jobId: job.id, jobName: job.name }, 'Accounting job missing outboxId');
        return { skipped: true };
      }

      const result = await postInternalAccountingEvent(data.outboxId);
      deps.logger.info(
        { jobId: job.id, outboxId: data.outboxId, eventType: data.eventType, result },
        'Accounting event processed',
      );
      return result;
    },
    { connection: deps.connection, concurrency: Number(process.env.ACCOUNTING_WORKER_CONCURRENCY || 3) },
  );

  return worker;
}
