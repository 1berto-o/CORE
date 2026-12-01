import clsx from 'clsx';
import type { WorkflowNodeType } from './workflow-types';

const LABELS: Record<string, string> = {
  DRAFT: 'Rascunho',
  PUBLISHED: 'Publicado',
  ARCHIVED: 'Arquivado',
  RUNNING: 'Em execução',
  WAITING: 'Aguardando',
  COMPLETED: 'Concluído',
  CANCELLED: 'Cancelado',
  FAILED: 'Falha',
  SUSPENDED: 'Suspenso',
  PENDING: 'Pendente',
  CLAIMED: 'Assumida',
  REJECTED: 'Rejeitada',
  EXPIRED: 'Expirada',
  APPROVED: 'Aprovada',
  CHANGES_REQUESTED: 'Ajustes solicitados',
  FIRED: 'Disparado',
};

const GOOD = new Set(['PUBLISHED', 'COMPLETED', 'APPROVED', 'FIRED', 'ACTIVE']);
const BAD = new Set(['FAILED', 'CANCELLED', 'REJECTED', 'EXPIRED']);
const WARN = new Set(['WAITING', 'RUNNING', 'PENDING', 'CLAIMED', 'SUSPENDED', 'DRAFT', 'CHANGES_REQUESTED']);

export function WorkflowStatusPill({ status }: { status: string }) {
  const cls = GOOD.has(status)
    ? 'badge-active'
    : BAD.has(status)
      ? 'badge-inactive'
      : WARN.has(status)
        ? 'badge-warn'
        : 'badge-neutral';
  return <span className={cls}>{LABELS[status] || status}</span>;
}

export const NODE_TYPE_META: Record<
  WorkflowNodeType,
  { label: string; short: string; border: string; bg: string }
> = {
  START: { label: 'Início', short: 'START', border: 'border-emerald-500/60', bg: 'bg-emerald-500/10' },
  END: { label: 'Fim', short: 'END', border: 'border-rose-500/60', bg: 'bg-rose-500/10' },
  USER_TASK: { label: 'Tarefa Humana', short: 'TAREFA', border: 'border-sky-500/60', bg: 'bg-sky-500/10' },
  APPROVAL: { label: 'Aprovação', short: 'APROV', border: 'border-amber-500/60', bg: 'bg-amber-500/10' },
  EXCLUSIVE_GATEWAY: { label: 'Gateway Exclusivo', short: 'XOR', border: 'border-purple-500/60', bg: 'bg-purple-500/10' },
  PARALLEL_GATEWAY: { label: 'Gateway Paralelo', short: 'AND', border: 'border-indigo-500/60', bg: 'bg-indigo-500/10' },
  TIMER: { label: 'Timer / Atraso', short: 'TIMER', border: 'border-orange-500/60', bg: 'bg-orange-500/10' },
  SERVICE_TASK: { label: 'Integração CORE', short: 'SERVIÇO', border: 'border-teal-500/60', bg: 'bg-teal-500/10' },
  NOTIFICATION: { label: 'Notificação', short: 'NOTIF', border: 'border-cyan-500/60', bg: 'bg-cyan-500/10' },
};

export function NodeBadge({ type }: { type: WorkflowNodeType }) {
  const m = NODE_TYPE_META[type];
  return (
    <span className={clsx('inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide', m.border, m.bg)}>
      {m.short}
    </span>
  );
}
