import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Check, Clock, Hand, MessageSquare, UserPlus, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import { fmtDateTime, FormModal, Pagination, Tabs } from '../../components/module-ui';
import { WorkflowStatusPill } from './workflow-ui';
import type { WorkflowTaskItem } from './workflow-types';

type TaskScope = 'mine' | 'group' | 'approvals' | 'all';

export function WorkflowTasksPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [scope, setScope] = useState<TaskScope>('mine');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [decideTask, setDecideTask] = useState<WorkflowTaskItem | null>(null);
  const [delegateTask, setDelegateTask] = useState<WorkflowTaskItem | null>(null);
  const [slaTask, setSlaTask] = useState<WorkflowTaskItem | null>(null);
  const [commentTaskId, setCommentTaskId] = useState<string | null>(null);
  const [commentBody, setCommentBody] = useState('');

  const qs = new URLSearchParams({
    page: String(page),
    pageSize: '15',
    scope,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(overdueOnly ? { overdue: 'true' } : {}),
  });

  const q = useQuery({
    queryKey: ['workflow-tasks', scope, statusFilter, search, overdueOnly, page],
    queryFn: () =>
      api<{ data: WorkflowTaskItem[]; meta: { page: number; totalPages: number; total: number } }>(
        `/workflows/tasks?${qs.toString()}`,
      ),
  });

  const usersQuery = useQuery({
    queryKey: ['org-users-select'],
    queryFn: () => api<{ data: Array<{ id: string; name: string; email: string }> }>('/users?pageSize=100'),
    enabled: Boolean(delegateTask),
  });

  const taskDetailQuery = useQuery({
    queryKey: ['workflow-task-detail', commentTaskId],
    queryFn: () => api<WorkflowTaskItem>(`/workflows/tasks/${commentTaskId}`),
    enabled: Boolean(commentTaskId),
  });

  const claimMut = useMutation({
    mutationFn: (id: string) => api(`/workflows/tasks/${id}/claim`, { method: 'POST' }),
    onSuccess: () => {
      setErrMsg(null);
      void qc.invalidateQueries({ queryKey: ['workflow-tasks'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const decideMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      api(`/workflows/tasks/${id}/decide`, { method: 'POST', body }),
    onSuccess: () => {
      setDecideTask(null);
      setErrMsg(null);
      void qc.invalidateQueries({ queryKey: ['workflow-tasks'] });
      void qc.invalidateQueries({ queryKey: ['workflow-instances'] });
      void qc.invalidateQueries({ queryKey: ['workflow-dashboard'] });
      void qc.invalidateQueries({ queryKey: ['workflow-notifications'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const delegateMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      api(`/workflows/tasks/${id}/delegate`, { method: 'POST', body }),
    onSuccess: () => {
      setDelegateTask(null);
      setErrMsg(null);
      void qc.invalidateQueries({ queryKey: ['workflow-tasks'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const slaMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      api(`/workflows/tasks/${id}/sla`, { method: 'PATCH', body }),
    onSuccess: () => {
      setSlaTask(null);
      setErrMsg(null);
      void qc.invalidateQueries({ queryKey: ['workflow-tasks'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const commentMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) =>
      api(`/workflows/tasks/${id}/comments`, { method: 'POST', body: { body } }),
    onSuccess: () => {
      setCommentBody('');
      void qc.invalidateQueries({ queryKey: ['workflow-task-detail', commentTaskId] });
      void qc.invalidateQueries({ queryKey: ['workflow-tasks'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  return (
    <div>
      <PageHeader
        eyebrow="BPM & Workflows"
        title="Central de Tarefas e Aprovações"
        description="Assuma, delegue, comente e registre decisões formais com trilha de auditoria."
      />

      <Tabs
        value={scope}
        onChange={(v) => {
          setPage(1);
          setScope(v);
        }}
        tabs={[
          { id: 'mine', label: 'Minhas Tarefas' },
          { id: 'group', label: 'Tarefas do Grupo' },
          { id: 'approvals', label: 'Aprovações' },
          { id: 'all', label: 'Histórico / Todas' },
        ]}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3 text-xs">
        <input
          className="input max-w-xs text-xs"
          placeholder="Buscar por tarefa ou instância..."
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
        />
        <div className="w-[12rem]">
          <Select
            size="sm"
            ariaLabel="Filtrar estado da tarefa"
            value={statusFilter}
            onChange={(val) => {
              setPage(1);
              setStatusFilter(val);
            }}
            options={[
              { value: '', label: 'Todos os estados' },
              { value: 'PENDING', label: 'Pendente' },
              { value: 'CLAIMED', label: 'Assumida' },
              { value: 'COMPLETED', label: 'Concluída' },
              { value: 'REJECTED', label: 'Rejeitada' },
              { value: 'CANCELLED', label: 'Cancelada' },
              { value: 'EXPIRED', label: 'Expirada' },
            ]}
          />
        </div>
        <label className="flex items-center gap-2 text-ink">
          <input
            type="checkbox"
            checked={overdueOnly}
            onChange={(e) => {
              setPage(1);
              setOverdueOnly(e.target.checked);
            }}
          />
          Somente tarefas atrasadas (SLA vencido)
        </label>
      </div>

      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : errMsg} />
      {q.isLoading ? <LoadingBlock /> : null}

      {q.data && q.data.data.length === 0 ? (
        <EmptyState title="Nenhuma tarefa nesta visão" hint="Quando um processo alcançar uma etapa humana ou de aprovação, ela aparecerá aqui." />
      ) : null}

      {q.data && q.data.data.length > 0 ? (
        <div className="card-panel overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs text-ink-faint">
              <tr>
                <th className="px-4 py-3">Tarefa</th>
                <th className="px-4 py-3">Processo / Instância</th>
                <th className="px-4 py-3">Tipo / Papel</th>
                <th className="px-4 py-3">Prazo SLA</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {q.data.data.map((task) => {
                const isOpen = task.status === 'PENDING' || task.status === 'CLAIMED';
                const isOverdue = isOpen && Boolean(task.dueAt && new Date(task.dueAt) < new Date());
                return (
                  <tr key={task.id} className="hover:bg-canvas-overlay/40">
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs text-accent-strong">{task.number}</div>
                      <div className="font-medium text-ink">{task.title}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <Link className="font-mono text-accent-strong hover:underline" to={`/workflow/instances/${task.instance.id}`}>
                        {task.instance.number}
                      </Link>
                      <div className="text-ink-muted">{task.instance.definition.name}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-muted">
                      <div>{task.taskType === 'APPROVAL' ? 'Aprovação' : 'Tarefa'}</div>
                      {task.assigneeRoleCode ? <div className="text-ink-faint">Papel: {task.assigneeRoleCode}</div> : null}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className={isOverdue ? 'font-semibold text-danger' : 'text-ink-muted'}>
                        {fmtDateTime(task.dueAt)}
                      </span>
                      {task.escalatedAt ? <div className="text-[10px] text-warn">Escalonada</div> : null}
                    </td>
                    <td className="px-4 py-3">
                      <WorkflowStatusPill status={task.status} />
                      {task.outcome ? <div className="mt-1 text-[10px] text-ink-faint">{task.outcome}</div> : null}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {isOpen && task.status === 'PENDING' && hasPermission('workflow.tasks.claim') ? (
                          <button
                            type="button"
                            className="btn-secondary px-2 py-1 text-xs"
                            onClick={() => claimMut.mutate(task.id)}
                          >
                            <Hand size={12} />
                            Assumir
                          </button>
                        ) : null}
                        {isOpen && hasPermission('workflow.tasks.complete') ? (
                          <button
                            type="button"
                            className="btn-primary px-2 py-1 text-xs"
                            onClick={() => {
                              setErrMsg(null);
                              setDecideTask(task);
                            }}
                          >
                            <Check size={12} />
                            {task.taskType === 'APPROVAL' ? 'Decidir' : 'Concluir'}
                          </button>
                        ) : null}
                        {isOpen && hasPermission('workflow.tasks.delegate') ? (
                          <button
                            type="button"
                            className="btn-secondary px-2 py-1 text-xs"
                            onClick={() => {
                              setErrMsg(null);
                              setDelegateTask(task);
                            }}
                          >
                            <UserPlus size={12} />
                            Delegar
                          </button>
                        ) : null}
                        {isOpen && hasPermission('workflow.admin') ? (
                          <button
                            type="button"
                            className="btn-ghost px-2 py-1 text-xs"
                            onClick={() => {
                              setErrMsg(null);
                              setSlaTask(task);
                            }}
                            title="Ajustar SLA"
                          >
                            <Clock size={12} />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="btn-ghost px-2 py-1 text-xs"
                          onClick={() => setCommentTaskId(task.id)}
                          title="Comentários"
                        >
                          <MessageSquare size={12} />
                          {task._count?.comments ? ` ${task._count.comments}` : ''}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      <Pagination meta={q.data?.meta} onPage={setPage} />

      <FormModal
        open={Boolean(decideTask)}
        title={decideTask ? `${decideTask.taskType === 'APPROVAL' ? 'Decisão de Aprovação' : 'Concluir Tarefa'}: ${decideTask.title}` : 'Decidir'}
        idPrefix="wf-decide"
        submitLabel="Confirmar Decisão"
        pending={decideMut.isPending}
        error={errMsg}
        onClose={() => setDecideTask(null)}
        fields={[
          {
            name: 'decision',
            label: 'Decisão / Resultado',
            type: 'select',
            required: true,
            defaultValue: decideTask?.taskType === 'APPROVAL' ? 'APPROVED' : 'COMPLETED',
            options:
              decideTask?.taskType === 'APPROVAL'
                ? [
                    { value: 'APPROVED', label: 'Aprovar' },
                    { value: 'REJECTED', label: 'Rejeitar' },
                    { value: 'CHANGES_REQUESTED', label: 'Solicitar Ajustes' },
                  ]
                : [
                    { value: 'COMPLETED', label: 'Concluir Tarefa' },
                    { value: 'REJECTED', label: 'Rejeitar' },
                  ],
          },
          { name: 'justification', label: 'Justificativa / Parecer', type: 'textarea', full: true },
        ]}
        onSubmit={(v) => {
          if (!decideTask) return;
          decideMut.mutate({
            id: decideTask.id,
            body: {
              decision: v.decision,
              justification: v.justification || undefined,
              version: decideTask.version,
            },
          });
        }}
      />

      <FormModal
        open={Boolean(delegateTask)}
        title={delegateTask ? `Delegar Tarefa ${delegateTask.number}` : 'Delegar Tarefa'}
        idPrefix="wf-delegate"
        submitLabel="Delegar"
        pending={delegateMut.isPending}
        error={errMsg}
        onClose={() => setDelegateTask(null)}
        fields={[
          {
            name: 'targetUserId',
            label: 'Novo responsável',
            type: 'select',
            required: true,
            full: true,
            options: (usersQuery.data?.data || []).map((u) => ({ value: u.id, label: `${u.name} (${u.email})` })),
          },
          { name: 'reason', label: 'Motivo da delegação', type: 'textarea', full: true },
        ]}
        onSubmit={(v) => {
          if (!delegateTask) return;
          delegateMut.mutate({
            id: delegateTask.id,
            body: { targetUserId: v.targetUserId, reason: v.reason || undefined },
          });
        }}
      />

      <FormModal
        open={Boolean(slaTask)}
        title={slaTask ? `Ajustar Prazo / SLA — ${slaTask.number}` : 'Ajustar SLA'}
        idPrefix="wf-sla"
        submitLabel="Atualizar SLA"
        pending={slaMut.isPending}
        error={errMsg}
        onClose={() => setSlaTask(null)}
        fields={[
          { name: 'dueAt', label: 'Novo vencimento (ISO)', placeholder: new Date(Date.now() + 86400000).toISOString(), full: true },
          { name: 'reason', label: 'Justificativa da alteração', required: true, full: true },
        ]}
        onSubmit={(v) => {
          if (!slaTask) return;
          slaMut.mutate({
            id: slaTask.id,
            body: { dueAt: v.dueAt || undefined, reason: v.reason },
          });
        }}
      />

      <Modal open={Boolean(commentTaskId)} title="Comentários da Tarefa" onClose={() => setCommentTaskId(null)}>
        <div className="space-y-4">
          <div className="max-h-60 space-y-2 overflow-y-auto">
            {(taskDetailQuery.data?.comments || []).length === 0 ? (
              <p className="text-xs text-ink-muted">Nenhum comentário registrado.</p>
            ) : (
              taskDetailQuery.data?.comments?.map((c) => (
                <div key={c.id} className="rounded border border-line bg-canvas-overlay/40 p-2.5 text-xs">
                  <div className="text-[10px] text-ink-faint">{fmtDateTime(c.createdAt)}</div>
                  <div className="mt-1 text-ink">{c.body}</div>
                </div>
              ))
            )}
          </div>
          <div className="flex gap-2">
            <input
              className="input flex-1 text-xs"
              placeholder="Escreva um comentário..."
              value={commentBody}
              onChange={(e) => setCommentBody(e.target.value)}
            />
            <button
              type="button"
              className="btn-primary px-3 text-xs"
              disabled={!commentBody.trim() || commentMut.isPending || !commentTaskId}
              onClick={() => commentTaskId && commentMut.mutate({ id: commentTaskId, body: commentBody.trim() })}
            >
              Enviar
            </button>
            <button type="button" className="btn-ghost px-2" onClick={() => setCommentTaskId(null)} aria-label="Fechar">
              <X size={14} />
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
