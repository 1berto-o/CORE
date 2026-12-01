import { Queue, Worker, JobsOptions } from 'bullmq';
import IORedis from 'ioredis';
import { PrismaClient, WorkflowTaskStatus, WorkflowTimerStatus } from '@prisma/client';
import { EVENT_TYPES, QUEUE_NAMES } from '@core/contracts';
import * as crypto from 'node:crypto';
import pino from 'pino';

export interface WorkflowWorkerDeps {
  prisma: PrismaClient;
  connection: IORedis;
  workflowQueue: Queue;
  defaultJobOpts: JobsOptions;
  logger: pino.Logger;
}

function getApiBaseUrl(): string {
  return process.env.API_INTERNAL_URL || process.env.API_URL || 'http://127.0.0.1:3000';
}

function signWorkerPayload(payload: string): { timestamp: string; signature: string } {
  const timestamp = String(Date.now());
  const secret = process.env.JWT_ACCESS_SECRET || '';
  if (!secret) {
    throw new Error('JWT_ACCESS_SECRET is not configured for worker internal API calls');
  }
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}:${payload}`)
    .digest('hex');
  return { timestamp, signature };
}

async function postInternalApi(path: string, payloadToSign: string): Promise<unknown> {
  const { timestamp, signature } = signWorkerPayload(payloadToSign);
  const url = `${getApiBaseUrl()}/api/v1${path}`;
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
    throw new Error(`Internal API call ${path} failed (${res.status}): ${txt}`);
  }
  return res.json();
}

export async function recoverPendingTimersAndEscalations(deps: WorkflowWorkerDeps) {
  const now = new Date();
  const dueTimers = await deps.prisma.workflowTimer.findMany({
    where: { status: WorkflowTimerStatus.PENDING, fireAt: { lte: now } },
    orderBy: { fireAt: 'asc' },
    take: 50,
  });

  for (const timer of dueTimers) {
    const jobId = `wf-timer-fire__${timer.id}`;
    await deps.workflowQueue.add(
      'workflow.timer.fire',
      { timerId: timer.id, instanceId: timer.instanceId },
      { ...deps.defaultJobOpts, jobId },
    );
  }

  const dueEscalations = await deps.prisma.workflowTask.findMany({
    where: {
      status: { in: [WorkflowTaskStatus.PENDING, WorkflowTaskStatus.CLAIMED] },
      escalationAt: { lte: now },
      escalatedAt: null,
    },
    take: 50,
  });

  if (dueEscalations.length > 0) {
    await deps.workflowQueue.add(
      'workflow.task.escalate',
      { count: dueEscalations.length },
      { ...deps.defaultJobOpts, jobId: `wf-escalate-batch__${Math.floor(now.getTime() / 15_000)}` },
    );
  }
}

export function createWorkflowWorker(deps: WorkflowWorkerDeps): Worker {
  const worker = new Worker(
    QUEUE_NAMES.WORKFLOW,
    async (job) => {
      const data = (job.data || {}) as {
        eventType?: string;
        timerId?: string;
        payload?: { timerId?: string; delayMs?: number; instanceId?: string };
      };

      // Outbox event: schedule delayed timer job in BullMQ
      if (data.eventType === EVENT_TYPES.WORKFLOW_TIMER_SCHEDULED && data.payload?.timerId) {
        const timerId = data.payload.timerId;
        const delay = Math.max(0, Number(data.payload.delayMs ?? 0));
        await deps.workflowQueue.add(
          'workflow.timer.fire',
          { timerId, instanceId: data.payload.instanceId },
          {
            ...deps.defaultJobOpts,
            delay,
            jobId: `wf-timer-fire__${timerId}`,
          },
        );
        deps.logger.info({ timerId, delay }, 'Scheduled BullMQ delayed workflow timer');
        return { scheduled: true, timerId };
      }

      if (job.name === 'workflow.timer.fire') {
        const timerId = data.timerId || data.payload?.timerId;
        if (!timerId) throw new Error('Missing timerId on workflow.timer.fire job');
        try {
          const result = await postInternalApi(`/workflows/internal/timers/${timerId}/fire`, timerId);
          deps.logger.info({ jobId: job.id, timerId, result }, 'Workflow timer fired');
          return result;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          await deps.prisma.workflowTimer.updateMany({
            where: { id: timerId, status: WorkflowTimerStatus.PENDING },
            data: { attempts: { increment: 1 }, lastError: msg },
          });
          throw err;
        }
      }

      if (job.name === 'workflow.task.escalate') {
        try {
          const result = await postInternalApi('/workflows/internal/escalations/run', 'escalations');
          deps.logger.info({ jobId: job.id, result }, 'Workflow SLA escalations executed');
          return result;
        } catch (err) {
          deps.logger.warn({ jobId: job.id, err: (err as Error).message }, 'Workflow escalation via API failed');
          throw err;
        }
      }

      deps.logger.info({ jobId: job.id, name: job.name, eventType: data.eventType }, 'Processed workflow event');
      return { ok: true };
    },
    { connection: deps.connection, concurrency: Number(process.env.WORKFLOW_WORKER_CONCURRENCY || 5) },
  );

  return worker;
}
