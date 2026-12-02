import { Queue, Worker, JobsOptions } from 'bullmq';
import IORedis from 'ioredis';
import { FiscalIntegrationStatus, OutboxStatus, PrismaClient } from '@prisma/client';
import { EVENT_TYPES, QUEUE_NAMES } from '@core/contracts';
import * as crypto from 'node:crypto';
import pino from 'pino';

export interface FiscalWorkerDeps {
  prisma: PrismaClient;
  connection: IORedis;
  fiscalQueue: Queue;
  defaultJobOpts: JobsOptions;
  logger: pino.Logger;
}

export const FISCAL_SOURCE_EVENTS = new Set<string>([
  EVENT_TYPES.SALES_ORDER_CONFIRMED,
  EVENT_TYPES.FULFILLMENT_SHIPMENT_CONFIRMED,
  EVENT_TYPES.PURCHASING_PO_RECEIVED,
  EVENT_TYPES.INVENTORY_TRANSFER_DISPATCHED,
]);

function getApiBaseUrl(): string {
  return process.env.API_INTERNAL_URL || process.env.API_URL || 'http://127.0.0.1:3000';
}

function getFiscalWorkerHmacSecret(): string {
  const dedicated = (process.env.WORKER_INTERNAL_SECRET || '').trim();
  if (dedicated) {
    if (dedicated.length < 32) {
      throw new Error('WORKER_INTERNAL_SECRET must be at least 32 characters');
    }
    return dedicated;
  }
  const allowLegacy = process.env.WORKER_HMAC_LEGACY_FALLBACK === 'true';
  if (process.env.NODE_ENV === 'production' && !allowLegacy) {
    throw new Error('WORKER_INTERNAL_SECRET is required in production for fiscal worker internal API calls');
  }
  const legacy = (process.env.JWT_ACCESS_SECRET || '').trim();
  if (!legacy) {
    throw new Error('WORKER_INTERNAL_SECRET is not configured for fiscal worker internal API calls');
  }
  return legacy;
}

function signFiscalWorkerPayload(outboxId: string): { ts: string; sig: string } {
  const ts = String(Date.now());
  const secret = getFiscalWorkerHmacSecret();
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${ts}:fiscal:${outboxId}`)
    .digest('hex');
  return { ts, sig };
}

async function postInternalFiscalEvent(outboxId: string): Promise<unknown> {
  const { ts, sig } = signFiscalWorkerPayload(outboxId);
  const url = `${getApiBaseUrl()}/api/v1/fiscal/internal/process-event/${outboxId}`;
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
    throw new Error(`Fiscal internal API call failed (${res.status}): ${txt}`);
  }
  return res.json();
}

export async function recoverPendingFiscalIntegrations(deps: FiscalWorkerDeps) {
  const staleThreshold = new Date(Date.now() - 15_000);
  const recentWindow = new Date(Date.now() - 10 * 60_000);

  const pendingIntegrations = await deps.prisma.fiscalIntegration.findMany({
    where: {
      OR: [
        { status: FiscalIntegrationStatus.RETRY },
        { status: FiscalIntegrationStatus.PENDING, createdAt: { lte: staleThreshold } },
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
        : item.idempotencyKey.startsWith('fiscal-evt:')
          ? item.idempotencyKey.slice('fiscal-evt:'.length)
          : null;
    if (!outboxId) continue;

    await deps.fiscalQueue.add(
      item.eventType,
      { outboxId, eventType: item.eventType },
      { ...deps.defaultJobOpts, jobId: `fiscal-retry__${item.id}__${item.attempts}` },
    );
  }

  const recentEvents = await deps.prisma.outboxEvent.findMany({
    where: {
      status: OutboxStatus.PUBLISHED,
      eventType: { in: [...FISCAL_SOURCE_EVENTS] },
      createdAt: { gte: recentWindow, lte: staleThreshold },
    },
    orderBy: { createdAt: 'asc' },
    take: 50,
  });

  if (recentEvents.length > 0) {
    const keys = recentEvents.map((e) => `fiscal-evt:${e.id}`);
    const existing = await deps.prisma.fiscalIntegration.findMany({
      where: { idempotencyKey: { in: keys } },
      select: { idempotencyKey: true },
    });
    const existingKeys = new Set(existing.map((x) => x.idempotencyKey));

    for (const evt of recentEvents) {
      if (existingKeys.has(`fiscal-evt:${evt.id}`)) continue;
      await deps.fiscalQueue.add(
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
        { ...deps.defaultJobOpts, jobId: `fiscal-recover__${evt.id}` },
      );
    }
  }
}

export function createFiscalWorker(deps: FiscalWorkerDeps): Worker {
  return new Worker(
    QUEUE_NAMES.FISCAL,
    async (job) => {
      const { outboxId, eventType } = job.data as { outboxId?: string; eventType?: string };
      if (!outboxId) {
        deps.logger.warn({ jobId: job.id, eventType }, 'Fiscal job missing outboxId');
        return { skipped: true };
      }
      const result = await postInternalFiscalEvent(outboxId);
      deps.logger.info({ jobId: job.id, outboxId, eventType, result }, 'Fiscal outbox processed');
      return result;
    },
    {
      connection: deps.connection,
      concurrency: Number(process.env.FISCAL_WORKER_CONCURRENCY || 3),
    },
  );
}
