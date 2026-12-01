import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, PauseCircle, PlayCircle, RotateCcw, XCircle } from 'lucide-react';
import clsx from 'clsx';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { ConfirmModal, fmtDateTime, InfoCard, Section } from '../../components/module-ui';
import { NodeBadge, WorkflowStatusPill } from './workflow-ui';
import type { WorkflowInstanceItem } from './workflow-types';

export function WorkflowInstanceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [confirmKind, setConfirmKind] = useState<'suspend' | 'cancel' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ['workflow-instance', id],
    queryFn: () => api<WorkflowInstanceItem>(`/workflows/instances/${id}`),
    enabled: Boolean(id),
  });

  const actionMut = useMutation({
    mutationFn: ({ action, reason }: { action: 'suspend' | 'resume' | 'cancel' | 'retry'; reason?: string }) =>
      api(`/workflows/instances/${id}/${action}`, {
        method: 'POST',
        body: action === 'retry' ? {} : { reason },
      }),
    onSuccess: () => {
      setConfirmKind(null);
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['workflow-instance', id] });
      void qc.invalidateQueries({ queryKey: ['workflow-instances'] });
    },
    onError: (e) => setActionError(queryErrorMessage(e)),
  });

  if (q.isLoading) return <LoadingBlock />;
  if (q.isError || !q.data) {
    return <EmptyState title="Instância não encontrada" hint={q.isError ? queryErrorMessage(q.error) : undefined} />;
  }

  const inst = q.data;
  const completedNodeKeys = new Set(
    (inst.tokens || []).filter((t) => t.status === 'COMPLETED').map((t) => t.nodeKey),
  );
  const activeNodeKeys = new Set(inst.currentNodeKeys || []);
  const failedNodeKeys = new Set((inst.errors || []).filter((e) => !e.resolvedAt).map((e) => e.nodeKey).filter(Boolean));

  return (
    <div>
      <PageHeader
        eyebrow={`${inst.definition.code} · v${inst.version.version}`}
        title={`${inst.number} — ${inst.definition.name}`}
        description={`Iniciado em ${fmtDateTime(inst.startedAt)}${inst.completedAt ? ` · Concluído em ${fmtDateTime(inst.completedAt)}` : ''}`}
        actions={
          <>
            <Link className="btn-secondary" to="/workflow/instances">
              <ArrowLeft size={15} />
              Instâncias
            </Link>
            {(inst.status === 'RUNNING' || inst.status === 'WAITING') && hasPermission('workflow.instances.suspend') ? (
              <button type="button" className="btn-secondary" onClick={() => setConfirmKind('suspend')}>
                <PauseCircle size={15} />
                Suspender
              </button>
            ) : null}
            {inst.status === 'SUSPENDED' && hasPermission('workflow.instances.suspend') ? (
              <button type="button" className="btn-primary" onClick={() => actionMut.mutate({ action: 'resume' })}>
                <PlayCircle size={15} />
                Retomar
              </button>
            ) : null}
            {inst.status === 'FAILED' && hasPermission('workflow.admin') ? (
              <button type="button" className="btn-primary" onClick={() => actionMut.mutate({ action: 'retry' })}>
                <RotateCcw size={15} />
                Reexecutar
              </button>
            ) : null}
            {!['COMPLETED', 'CANCELLED'].includes(inst.status) && hasPermission('workflow.instances.cancel') ? (
              <button type="button" className="btn-danger" onClick={() => setConfirmKind('cancel')}>
                <XCircle size={15} />
                Cancelar
              </button>
            ) : null}
          </>
        }
      />

      <ErrorBanner message={actionError} />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <InfoCard label="Estado" value={<WorkflowStatusPill status={inst.status} />} />
        <InfoCard label="Etapas atuais" value={inst.currentNodeKeys.length > 0 ? inst.currentNodeKeys.join(', ') : '—'} />
        <InfoCard label="Módulo / Entidade" value={inst.businessModule ? `${inst.businessModule}${inst.businessEntityType ? ` (${inst.businessEntityType})` : ''}` : 'Geral'} />
        <InfoCard label="Tarefas / Aprovações" value={`${inst.tasks?.length ?? 0} tarefas · ${inst.approvals?.length ?? 0} aprovações`} />
      </div>

      {/* Execution Graph Trace */}
      {inst.version.nodes && inst.version.nodes.length > 0 ? (
        <Section title="Mapa de Execução">
          <div className="card-panel flex flex-wrap gap-3 p-4">
            {inst.version.nodes.map((node) => {
              const isCurrent = activeNodeKeys.has(node.nodeKey);
              const isDone = completedNodeKeys.has(node.nodeKey);
              const isErr = failedNodeKeys.has(node.nodeKey);
              return (
                <div
                  key={node.nodeKey}
                  className={clsx(
                    'min-w-[160px] rounded-lg border px-3 py-2 text-xs',
                    isErr
                      ? 'border-danger bg-danger/10'
                      : isCurrent
                        ? 'border-accent bg-accent/15 ring-2 ring-accent/30'
                        : isDone
                          ? 'border-emerald-500/50 bg-emerald-500/10'
                          : 'border-line bg-canvas-overlay/40 opacity-75',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <NodeBadge type={node.nodeType} />
                    <span className="font-mono text-[10px] text-ink-faint">{node.nodeKey}</span>
                  </div>
                  <div className="mt-1 font-medium text-ink">{node.label}</div>
                  <div className="mt-0.5 text-[10px] text-ink-muted">
                    {isErr ? 'Falha' : isCurrent ? 'Atual' : isDone ? 'Executado' : 'Pendente'}
                  </div>
                </div>
              );
            })}
          </div>
        </Section>
      ) : null}

      {/* Errors */}
      {inst.errors && inst.errors.length > 0 ? (
        <Section title="Erros de Execução">
          <div className="space-y-2">
            {inst.errors.map((err) => (
              <div key={err.id} className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger">
                <div className="font-semibold">
                  [{err.errorCode}] {err.nodeKey ? `Nó ${err.nodeKey} · ` : ''}
                  {fmtDateTime(err.createdAt)} {err.resolvedAt ? '(Resolvido)' : ''}
                </div>
                <div className="mt-1">{err.message}</div>
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      {/* Tasks & Approvals */}
      <Section
        title="Tarefas e Decisões"
        actions={
          <Link className="btn-secondary py-1 text-xs" to="/workflow/tasks">
            Abrir Central de Tarefas
          </Link>
        }
      >
        {!inst.tasks || inst.tasks.length === 0 ? (
          <div className="card-panel px-4 py-6 text-center text-xs text-ink-muted">Nenhuma tarefa humana criada nesta instância.</div>
        ) : (
          <div className="card-panel overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs text-ink-faint">
                <tr>
                  <th className="px-4 py-2.5">Tarefa</th>
                  <th className="px-4 py-2.5">Etapa</th>
                  <th className="px-4 py-2.5">Estado</th>
                  <th className="px-4 py-2.5">Prazo SLA</th>
                  <th className="px-4 py-2.5">Resultado / Justificativa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {inst.tasks.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-mono text-xs text-accent-strong">{t.number}</div>
                      <div className="text-xs font-medium text-ink">{t.title}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-ink-muted">{t.nodeKey}</td>
                    <td className="px-4 py-2.5">
                      <WorkflowStatusPill status={t.status} />
                    </td>
                    <td className="px-4 py-2.5 text-xs text-ink-muted">
                      {fmtDateTime(t.dueAt)}
                      {t.escalatedAt ? <div className="text-[10px] text-amber-400">Escalonada em {fmtDateTime(t.escalatedAt)}</div> : null}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-ink-muted">
                      {t.outcome || '—'}
                      {t.approval?.justification ? <div className="mt-0.5 italic">"{t.approval.justification}"</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* Timers */}
      {inst.timers && inst.timers.length > 0 ? (
        <Section title="Timers Persistidos">
          <div className="card-panel divide-y divide-line/60 text-xs">
            {inst.timers.map((tm) => (
              <div key={tm.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <div>
                  <span className="font-mono text-ink">{tm.nodeKey}</span> · Programado para {fmtDateTime(tm.fireAt)}
                  {tm.firedAt ? ` · Disparado em ${fmtDateTime(tm.firedAt)}` : ''}
                </div>
                <WorkflowStatusPill status={tm.status} />
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      {/* Execution Timeline */}
      <Section title="Linha do Tempo (Append-only)">
        <div className="card-panel divide-y divide-line/60 text-xs">
          {(inst.logs || []).map((log) => (
            <div key={log.id} className="flex items-start justify-between gap-4 px-4 py-2.5">
              <div>
                <span className="mr-2 rounded bg-canvas-overlay px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                  {log.eventType}
                </span>
                <span className="text-ink">{log.message}</span>
              </div>
              <span className="shrink-0 text-ink-faint">{fmtDateTime(log.createdAt)}</span>
            </div>
          ))}
        </div>
      </Section>

      {/* Context Payload */}
      <Section title="Contexto Controlado">
        <pre className="card-panel overflow-x-auto p-4 font-mono text-xs text-ink-muted">
          {JSON.stringify(inst.contextJson, null, 2)}
        </pre>
      </Section>

      <ConfirmModal
        open={confirmKind !== null}
        title={confirmKind === 'cancel' ? 'Cancelar Instância' : 'Suspender Instância'}
        message={
          confirmKind === 'cancel'
            ? 'Cancelar esta instância encerrará imediatamente tarefas e timers pendentes.'
            : 'Suspender pausa a execução até que o processo seja retomado manualmente.'
        }
        confirmLabel={confirmKind === 'cancel' ? 'Confirmar Cancelamento' : 'Suspender'}
        danger={confirmKind === 'cancel'}
        reasonLabel="Motivo"
        pending={actionMut.isPending}
        error={actionError}
        onClose={() => setConfirmKind(null)}
        onConfirm={(reason) => {
          if (confirmKind) actionMut.mutate({ action: confirmKind, reason });
        }}
      />
    </div>
  );
}
