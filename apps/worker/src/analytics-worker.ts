import { Queue, Worker, JobsOptions } from 'bullmq';
import IORedis from 'ioredis';
import { PrismaClient } from '@prisma/client';
import { EVENT_TYPES, QUEUE_NAMES } from '@core/contracts';
import * as crypto from 'node:crypto';
import pino from 'pino';

export interface AnalyticsWorkerDeps {
  prisma: PrismaClient;
  connection: IORedis;
  analyticsQueue: Queue;
  defaultJobOpts: JobsOptions;
  logger: pino.Logger;
}

const IGNORED_PREFIXES = ['analytics.', 'integration.', 'maintenance.', 'audit.'];

export function shouldFanoutToAnalytics(
  eventType: string,
  organizationId: string | null | undefined,
): boolean {
  if (!organizationId) return false;
  if (
    eventType === EVENT_TYPES.USER_CREATED ||
    eventType === EVENT_TYPES.USER_UPDATED ||
    eventType === EVENT_TYPES.FILE_UPLOADED
  ) {
    return false;
  }
  return !IGNORED_PREFIXES.some((prefix) => eventType.startsWith(prefix));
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
      'WORKER_INTERNAL_SECRET is required in production for analytics worker internal API calls',
    );
  }
  const legacy = (process.env.JWT_ACCESS_SECRET || '').trim();
  if (!legacy) {
    throw new Error('WORKER_INTERNAL_SECRET is not configured for analytics worker');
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

async function postInternalAnalyticsApi(path: string, subject: string): Promise<unknown> {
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
    signal: AbortSignal.timeout(65_000),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Analytics internal API call failed (${res.status}): ${txt}`);
  }
  return res.json();
}

export async function enqueueAnalyticsBootstrapIfNeeded(deps: AnalyticsWorkerDeps) {
  const activeOrgs = await deps.prisma.organization.findMany({
    where: { status: 'ACTIVE', deletedAt: null },
    select: { id: true },
  });
  if (activeOrgs.length === 0) return;
  const syncCount = await deps.prisma.analyticsSyncState.count();
  if (syncCount === 0) {
    await deps.analyticsQueue.add(
      'analytics.scheduled-sync',
      { task: 'sync-all', reason: 'initial_bootstrap' },
      { ...deps.defaultJobOpts, jobId: `analytics-bootstrap-${Math.floor(Date.now() / 60_000)}` },
    );
    deps.logger.info('Enqueued initial analytics bootstrap sync');
  }
}

export async function schedulePeriodicAnalyticsJobs(deps: AnalyticsWorkerDeps) {
  const bucket5m = Math.floor(Date.now() / (5 * 60_000));
  await deps.analyticsQueue.add(
    'analytics.scheduled-sync',
    { task: 'sync-all', reason: 'periodic_5m' },
    { ...deps.defaultJobOpts, jobId: `analytics-sync-5m-${bucket5m}` },
  );

  const hourBucket = Math.floor(Date.now() / (60 * 60_000));
  const orgs = await deps.prisma.organization.findMany({
    where: { status: 'ACTIVE', deletedAt: null },
    select: { id: true },
  });
  for (const org of orgs) {
    await deps.analyticsQueue.add(
      'analytics.reconcile-org',
      { task: 'reconcile-org', organizationId: org.id },
      { ...deps.defaultJobOpts, jobId: `analytics-reconcile-${org.id}-${hourBucket}` },
    );
  }
}

export function createAnalyticsWorker(deps: AnalyticsWorkerDeps) {
  return new Worker(
    QUEUE_NAMES.ANALYTICS,
    async (job) => {
      if (job.name === 'analytics.scheduled-sync') {
        const res = await postInternalAnalyticsApi('/api/v1/analytics/internal/sync-all', 'analytics-sync-all');
        deps.logger.info({ jobId: job.id, res }, 'Analytics scheduled sync completed');
        return res;
      }

      if (job.name === 'analytics.reconcile-org') {
        const orgId = (job.data as { organizationId?: string })?.organizationId;
        if (!orgId) return { skipped: true, reason: 'missing_org_id' };
        const res = await postInternalAnalyticsApi(
          `/api/v1/analytics/internal/reconcile/${orgId}`,
          orgId,
        );
        deps.logger.info({ jobId: job.id, orgId }, 'Analytics reconciliation completed');
        return res;
      }

      const outboxId = (job.data as { outboxId?: string })?.outboxId;
      if (!outboxId) {
        return { skipped: true, reason: 'missing_outbox_id' };
      }
      const res = await postInternalAnalyticsApi(
        `/api/v1/analytics/internal/events/${outboxId}`,
        outboxId,
      );
      deps.logger.info({ jobId: job.id, outboxId, eventType: job.name }, 'Analytics incremental projection updated');
      return res;
    },
    {
      connection: deps.connection,
      concurrency: Number(process.env.ANALYTICS_WORKER_CONCURRENCY || 2),
      limiter: { max: 20, duration: 1000 },
    },
  );
}
