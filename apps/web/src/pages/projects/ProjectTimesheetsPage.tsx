import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import {
  ConfirmModal,
  FormModal,
  Pagination,
  StatusPill,
  fmtDate,
  fmtNumber,
  optNum,
  optStr,
  statusLabel,
  toDateInput,
  todayIso,
} from '../../components/module-ui';
import { TIMESHEET_STATUSES, type Paginated, type Project, type Timesheet } from './project-types';

type Action =
  | { kind: 'submit'; row: Timesheet }
  | { kind: 'approve'; row: Timesheet }
  | { kind: 'reject'; row: Timesheet };

export function ProjectTimesheetsPage() {
  const { hasPermission, session } = useAuth();
  const qc = useQueryClient();
  const canManage = hasPermission('projects.timesheets.manage');
  const canApprove = hasPermission('projects.timesheets.approve');

  const [projectId, setProjectId] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [mine, setMine] = useState(false);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editRow, setEditRow] = useState<Timesheet | null>(null);
  const [action, setAction] = useState<Action | null>(null);

  const projectsQ = useQuery({
    queryKey: ['projects-pick'],
    queryFn: () => api<Paginated<Project>>('/projects?pageSize=100'),
  });
  const projects = projectsQ.data?.data || [];
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const openProjects = projects.filter((p) => p.status !== 'COMPLETED' && p.status !== 'CANCELLED');

  const userId = session?.user.id;
  const q = useQuery({
    queryKey: ['project-timesheets', { projectId, status, from, to, mine, page, userId }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (projectId) qs.set('projectId', projectId);
      if (status) qs.set('status', status);
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      if (mine && userId) qs.set('userId', userId);
      return api<Paginated<Timesheet>>(`/projects/timesheets?${qs.toString()}`);
    },
  });

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['project-timesheets'] });
    await qc.invalidateQueries({ queryKey: ['projects-dashboard'] });
    await qc.invalidateQueries({ queryKey: ['project'] });
  };

  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/projects/timesheets', { method: 'POST', body }),
    onSuccess: async () => {
      setCreateOpen(false);
      setError(null);
      await refresh();
    },
    onError: (e: Error) => setError(e.message),
  });

  const update = useMutation({
    mutationFn: (a: { id: string; body: Record<string, unknown> }) =>
      api(`/projects/timesheets/${a.id}`, { method: 'PATCH', body: a.body }),
    onSuccess: async () => {
      setEditRow(null);
      setError(null);
      await refresh();
    },
    onError: (e: Error) => setError(e.message),
  });

  const run = useMutation({
    mutationFn: (a: { id: string; verb: 'submit' | 'approve' | 'reject'; reason?: string }) =>
      api(`/projects/timesheets/${a.id}/${a.verb}`, {
        method: 'POST',
        body: a.verb === 'reject' ? { reason: a.reason } : {},
      }),
    onSuccess: async () => {
      setAction(null);
      setError(null);
      await refresh();
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data?.data || [];
  const totalHours = rows.reduce((acc, r) => acc + Number(r.hours), 0);

  const actionText = (a: Action) =>
    a.kind === 'submit'
      ? `Enviar para aprovação o apontamento de ${fmtNumber(a.row.hours)}h em ${fmtDate(a.row.workDate)}? Após o envio ele não poderá ser editado.`
      : a.kind === 'approve'
        ? `Aprovar o apontamento de ${fmtNumber(a.row.hours)}h em ${fmtDate(a.row.workDate)}? As horas serão contabilizadas no projeto.`
        : `Rejeitar o apontamento de ${fmtNumber(a.row.hours)}h em ${fmtDate(a.row.workDate)}?`;

  return (
    <div>
      <PageHeader
        eyebrow="Projetos"
        title="Apontamentos de horas"
        description="Registre horas trabalhadas, envie para aprovação e acompanhe a situação."
        actions={
          canManage ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                setError(null);
                setCreateOpen(true);
              }}
            >
              Novo apontamento
            </button>
          ) : null
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <label className="label" htmlFor="ts-f-project">
            Projeto
          </label>
          <Select
            id="ts-f-project"
            ariaLabel="Projeto"
            value={projectId}
            loading={projectsQ.isLoading}
            onChange={(v) => {
              setProjectId(v);
              setPage(1);
            }}
            options={[
              { value: '', label: 'Todos' },
              ...projects.map((p) => ({ value: p.id, label: `${p.number} — ${p.name}` })),
            ]}
          />
        </div>
        <div>
          <label className="label" htmlFor="ts-f-status">
            Status
          </label>
          <Select
            id="ts-f-status"
            ariaLabel="Status"
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            options={[
              { value: '', label: 'Todos' },
              ...TIMESHEET_STATUSES.map((s) => ({ value: s, label: statusLabel(s) })),
            ]}
          />
        </div>
        <div>
          <label className="label" htmlFor="ts-f-from">
            De
          </label>
          <input id="ts-f-from" type="date" className="input" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
        </div>
        <div>
          <label className="label" htmlFor="ts-f-to">
            Até
          </label>
          <input id="ts-f-to" type="date" className="input" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
        </div>
      </div>
      <label className="mb-4 flex items-center gap-2 text-sm text-ink-muted">
        <input type="checkbox" checked={mine} onChange={(e) => { setMine(e.target.checked); setPage(1); }} />
        Somente meus apontamentos
      </label>

      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !q.isError && !rows.length ? (
        <EmptyState title="Nenhum apontamento" hint="Ajuste os filtros ou registre um novo apontamento." />
      ) : null}
      {rows.length ? (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Projeto</th>
                  <th>Horas</th>
                  <th>Atividade</th>
                  <th>Descrição</th>
                  <th>Status</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const proj = projectById.get(r.projectId);
                  const isMine = r.userId === userId;
                  return (
                    <tr key={r.id}>
                      <td>{fmtDate(r.workDate)}</td>
                      <td>
                        <Link className="text-accent hover:underline" to={`/projects/${r.projectId}`}>
                          {proj?.number || r.projectId.slice(0, 8)}
                        </Link>
                      </td>
                      <td className="tabular-nums">{fmtNumber(r.hours)}</td>
                      <td>{r.activityType || '—'}</td>
                      <td>
                        {r.description || '—'}
                        {r.status === 'REJECTED' && r.rejectionReason ? (
                          <div className="text-xs text-danger">Rejeitado: {r.rejectionReason}</div>
                        ) : null}
                      </td>
                      <td>
                        <StatusPill status={r.status} />
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {canManage && (r.status === 'DRAFT' || r.status === 'REJECTED') ? (
                            <button
                              className="btn-secondary px-2 py-1 text-xs"
                              type="button"
                              onClick={() => {
                                setError(null);
                                setEditRow(r);
                              }}
                            >
                              Editar
                            </button>
                          ) : null}
                          {canManage && r.status === 'DRAFT' && isMine ? (
                            <button
                              className="btn-primary px-2 py-1 text-xs"
                              type="button"
                              onClick={() => {
                                setError(null);
                                setAction({ kind: 'submit', row: r });
                              }}
                            >
                              Enviar
                            </button>
                          ) : null}
                          {canApprove && r.status === 'SUBMITTED' ? (
                            <>
                              <button
                                className="btn-primary px-2 py-1 text-xs"
                                type="button"
                                onClick={() => {
                                  setError(null);
                                  setAction({ kind: 'approve', row: r });
                                }}
                              >
                                Aprovar
                              </button>
                              <button
                                className="btn-danger px-2 py-1 text-xs"
                                type="button"
                                onClick={() => {
                                  setError(null);
                                  setAction({ kind: 'reject', row: r });
                                }}
                              >
                                Rejeitar
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-ink-muted">Total nesta página: {fmtNumber(totalHours)} h</p>
          <Pagination meta={q.data?.meta} onPage={setPage} />
        </>
      ) : null}

      <ConfirmModal
        open={!!action}
        title={action ? (action.kind === 'submit' ? 'Enviar apontamento' : action.kind === 'approve' ? 'Aprovar apontamento' : 'Rejeitar apontamento') : ''}
        message={action ? actionText(action) : ''}
        confirmLabel={action?.kind === 'submit' ? 'Enviar' : action?.kind === 'approve' ? 'Aprovar' : 'Rejeitar'}
        danger={action?.kind === 'reject'}
        reasonLabel={action?.kind === 'reject' ? 'Motivo da rejeição' : undefined}
        reasonRequired={action?.kind === 'reject'}
        pending={run.isPending}
        error={error}
        onClose={() => setAction(null)}
        onConfirm={(reason) => action && run.mutate({ id: action.row.id, verb: action.kind, reason })}
      />

      <FormModal
        open={createOpen}
        title="Novo apontamento"
        idPrefix="ts"
        submitLabel="Registrar horas"
        pending={create.isPending}
        error={error}
        onClose={() => setCreateOpen(false)}
        fields={[
          {
            name: 'projectId',
            label: 'Projeto',
            type: 'select',
            required: true,
            full: true,
            defaultValue: projectId && openProjects.some((p) => p.id === projectId) ? projectId : '',
            options: openProjects.map((p) => ({ value: p.id, label: `${p.number} — ${p.name}` })),
          },
          { name: 'workDate', label: 'Data trabalhada', type: 'date', required: true, defaultValue: todayIso() },
          { name: 'hours', label: 'Horas (0,01–24)', type: 'number', required: true, min: 0.01, max: 24, step: '0.25' },
          { name: 'activityType', label: 'Tipo de atividade', maxLength: 80 },
          { name: 'description', label: 'Descrição', type: 'textarea' },
        ]}
        onSubmit={(v) =>
          create.mutate({
            projectId: v.projectId,
            workDate: v.workDate,
            hours: optNum(v.hours),
            activityType: optStr(v.activityType),
            description: optStr(v.description),
          })
        }
      />

      <FormModal
        open={!!editRow}
        title="Editar apontamento"
        idPrefix="tse"
        pending={update.isPending}
        error={error}
        onClose={() => setEditRow(null)}
        fields={[
          { name: 'workDate', label: 'Data trabalhada', type: 'date', required: true, defaultValue: toDateInput(editRow?.workDate) },
          { name: 'hours', label: 'Horas (0,01–24)', type: 'number', required: true, min: 0.01, max: 24, step: '0.25', defaultValue: editRow ? String(editRow.hours) : '' },
          { name: 'activityType', label: 'Tipo de atividade', maxLength: 80, defaultValue: editRow?.activityType || '' },
          { name: 'description', label: 'Descrição', type: 'textarea', defaultValue: editRow?.description || '' },
        ]}
        onSubmit={(v) =>
          editRow &&
          update.mutate({
            id: editRow.id,
            body: {
              workDate: v.workDate,
              hours: optNum(v.hours),
              activityType: optStr(v.activityType),
              description: optStr(v.description),
            },
          })
        }
      />
    </div>
  );
}
