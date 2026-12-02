import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import {
  ConfirmModal,
  FormModal,
  ProgressBar,
  StatusPill,
  fmtDate,
  fmtNumber,
  optNum,
  optStr,
  statusLabel,
} from '../../components/module-ui';
import {
  TASK_STATUSES,
  TASK_TRANSITIONS,
  priorityOptions,
  type Paginated,
  type Project,
  type Task,
  type TaskStatus,
} from './project-types';

export function ProjectTasksPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const projectId = params.get('projectId') || '';
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [pending, setPending] = useState<{ task: Task; to: TaskStatus } | null>(null);

  const canManage = hasPermission('projects.tasks.manage');

  const projectsQ = useQuery({
    queryKey: ['projects-pick'],
    queryFn: () => api<Paginated<Project>>('/projects?pageSize=100'),
  });

  const tasksQ = useQuery({
    queryKey: ['project-tasks-board', projectId],
    queryFn: () => api<Paginated<Task>>(`/projects/tasks?pageSize=100${projectId ? `&projectId=${projectId}` : ''}`),
  });

  const projects = projectsQ.data?.data || [];
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const tasks = tasksQ.data?.data || [];
  const selected = projectId ? projectById.get(projectId) : undefined;

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['project-tasks-board'] });
    await qc.invalidateQueries({ queryKey: ['project'] });
    await qc.invalidateQueries({ queryKey: ['projects-dashboard'] });
  };

  const transition = useMutation({
    mutationFn: (a: { id: string; toStatus: TaskStatus; reason?: string }) =>
      api(`/projects/tasks/${a.id}/transition`, {
        method: 'POST',
        body: { toStatus: a.toStatus, reason: a.reason },
      }),
    onSuccess: async () => {
      setPending(null);
      setError(null);
      await refresh();
    },
    onError: (e: Error) => setError(e.message),
  });

  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/projects/tasks', { method: 'POST', body }),
    onSuccess: async () => {
      setCreateOpen(false);
      setError(null);
      await refresh();
    },
    onError: (e: Error) => setError(e.message),
  });

  const move = (task: Task, to: TaskStatus) => {
    setError(null);
    if (to === 'DONE' || to === 'CANCELLED') setPending({ task, to });
    else transition.mutate({ id: task.id, toStatus: to });
  };

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div>
      <PageHeader
        eyebrow="Projetos"
        title="Tarefas"
        description="Quadro de tarefas por status. Selecione um projeto para filtrar e criar tarefas."
        actions={
          canManage && selected ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                setError(null);
                setCreateOpen(true);
              }}
            >
              Nova tarefa
            </button>
          ) : null
        }
      />
      <div className="mb-4 max-w-md">
        <label className="label" htmlFor="tb-project">
          Projeto
        </label>
        <Select
          id="tb-project"
          ariaLabel="Projeto"
          value={projectId}
          loading={projectsQ.isLoading}
          onChange={(val) => {
            const next = new URLSearchParams(params);
            if (val) next.set('projectId', val);
            else next.delete('projectId');
            setParams(next, { replace: true });
          }}
          options={[
            { value: '', label: 'Todos os projetos' },
            ...projects.map((p) => ({ value: p.id, label: `${p.number} — ${p.name}` })),
          ]}
        />
      </div>

      <ErrorBanner message={tasksQ.isError ? queryErrorMessage(tasksQ.error) : error} />
      {tasksQ.isLoading ? <LoadingBlock /> : null}
      {!tasksQ.isLoading && !tasksQ.isError && !tasks.length ? (
        <EmptyState
          title="Nenhuma tarefa"
          hint={selected ? 'Crie a primeira tarefa deste projeto.' : 'Nenhuma tarefa cadastrada no contexto ativo.'}
        />
      ) : null}

      {tasks.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          {TASK_STATUSES.map((status) => {
            const col = tasks.filter((t) => t.status === status);
            return (
              <div key={status} className="card-panel flex min-h-[8rem] flex-col p-3" data-testid={`task-col-${status}`}>
                <div className="mb-3 flex items-center justify-between">
                  <StatusPill status={status} />
                  <span className="text-xs text-ink-faint">{col.length}</span>
                </div>
                <div className="space-y-2">
                  {col.map((t) => {
                    const overdue =
                      (t.status === 'TODO' || t.status === 'IN_PROGRESS' || t.status === 'BLOCKED') &&
                      !!t.plannedEndDate &&
                      t.plannedEndDate.slice(0, 10) < today;
                    return (
                      <div key={t.id} className="rounded-lg border border-line bg-canvas p-3 text-sm">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-mono text-[11px] text-ink-faint">{t.number}</span>
                          <StatusPill status={t.priority} />
                        </div>
                        <div className="mt-1 font-medium text-ink">{t.title}</div>
                        {!projectId ? (
                          <Link className="text-xs text-accent hover:underline" to={`/projects/${t.projectId}`}>
                            {projectById.get(t.projectId)?.number || 'Projeto'}
                          </Link>
                        ) : null}
                        <div className={`mt-1 text-xs ${overdue ? 'font-medium text-danger' : 'text-ink-muted'}`}>
                          Prazo: {fmtDate(t.plannedEndDate)}
                          {overdue ? ' (atrasada)' : ''}
                        </div>
                        <div className="mt-1 text-xs text-ink-muted">
                          {fmtNumber(t.actualHours)}h / {fmtNumber(t.estimateHours)}h
                        </div>
                        <div className="mt-2">
                          <ProgressBar value={Number(t.percentComplete)} />
                        </div>
                        {canManage && TASK_TRANSITIONS[t.status].length ? (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {TASK_TRANSITIONS[t.status].map((to) => (
                              <button
                                key={to}
                                type="button"
                                className="btn-secondary px-2 py-0.5 text-[11px]"
                                disabled={transition.isPending}
                                onClick={() => move(t, to)}
                              >
                                → {statusLabel(to)}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      <ConfirmModal
        open={!!pending}
        title={pending ? `${statusLabel(pending.to)}: ${pending.task.number}` : ''}
        message={
          pending
            ? `Mover a tarefa "${pending.task.title}" para ${statusLabel(pending.to)}? Esta ação é definitiva.`
            : ''
        }
        danger={pending?.to === 'CANCELLED'}
        reasonLabel="Motivo (opcional)"
        pending={transition.isPending}
        error={error}
        onClose={() => setPending(null)}
        onConfirm={(reason) =>
          pending && transition.mutate({ id: pending.task.id, toStatus: pending.to, reason: reason || undefined })
        }
      />

      <FormModal
        open={createOpen}
        title={`Nova tarefa${selected ? ` — ${selected.number}` : ''}`}
        idPrefix="tk"
        submitLabel="Criar tarefa"
        pending={create.isPending}
        error={error}
        onClose={() => setCreateOpen(false)}
        fields={[
          { name: 'title', label: 'Título', required: true, maxLength: 255, full: true },
          { name: 'priority', label: 'Prioridade', type: 'select', options: priorityOptions(), required: true, defaultValue: 'MEDIUM' },
          { name: 'estimateHours', label: 'Estimativa (horas)', type: 'number', min: 0 },
          { name: 'plannedStartDate', label: 'Início previsto', type: 'date' },
          { name: 'plannedEndDate', label: 'Término previsto', type: 'date' },
          { name: 'description', label: 'Descrição', type: 'textarea' },
        ]}
        onSubmit={(v) => {
          const s = optStr(v.plannedStartDate);
          const e = optStr(v.plannedEndDate);
          if (s && e && e < s) {
            setError('O término previsto deve ser igual ou posterior ao início previsto.');
            return;
          }
          setError(null);
          create.mutate({
            projectId,
            title: v.title.trim(),
            priority: v.priority || undefined,
            estimateHours: optNum(v.estimateHours),
            plannedStartDate: s,
            plannedEndDate: e,
            description: optStr(v.description),
          });
        }}
      />
    </div>
  );
}
