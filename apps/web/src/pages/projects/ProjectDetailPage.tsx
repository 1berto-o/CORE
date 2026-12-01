import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import {
  ConfirmModal,
  FormModal,
  InfoCard,
  InlineEmpty,
  ProgressBar,
  Section,
  StatusPill,
  Tabs,
  fmtDate,
  fmtDateTime,
  fmtMoney,
  fmtNumber,
  optNum,
  optStr,
  statusLabel,
  toDateInput,
  type FieldDef,
  type FormValues,
} from '../../components/module-ui';
import {
  CHANGE_TRANSITIONS,
  ISSUE_TRANSITIONS,
  PROJECT_TRANSITIONS,
  PROJECT_TRANSITION_LABELS,
  RISK_TRANSITIONS,
  TASK_TRANSITIONS,
  WBS_TYPE_LABELS,
  priorityOptions,
  type Allocation,
  type Budget,
  type Paginated,
  type ProjectDetail,
  type ProjectStatus,
  type Schedule,
  type Task,
  type UserOption,
  type WbsNode,
} from './project-types';

type TabId =
  | 'overview'
  | 'wbs'
  | 'tasks'
  | 'milestones'
  | 'deliverables'
  | 'resources'
  | 'budget'
  | 'risks'
  | 'contracts';

type ModalState =
  | { kind: 'edit' }
  | { kind: 'wbs' }
  | { kind: 'task' }
  | { kind: 'milestone' }
  | { kind: 'deliverable' }
  | { kind: 'allocation' }
  | { kind: 'budget' }
  | { kind: 'revise'; budget: Budget }
  | { kind: 'risk' }
  | { kind: 'issue' }
  | { kind: 'change' };

type ConfirmState = {
  title: string;
  message: React.ReactNode;
  confirmLabel: string;
  danger?: boolean;
  reasonLabel?: string;
  reasonRequired?: boolean;
  run: (reason: string) => void;
};

type ActInput = { path: string; method?: string; body?: unknown };

function Table({ heads, children }: { heads: string[]; children: React.ReactNode }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            {heads.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function orderWbs(nodes: WbsNode[]): Array<{ node: WbsNode; depth: number }> {
  const byParent = new Map<string, WbsNode[]>();
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) {
    const key = n.parentId && ids.has(n.parentId) ? n.parentId : '';
    byParent.set(key, [...(byParent.get(key) || []), n]);
  }
  const out: Array<{ node: WbsNode; depth: number }> = [];
  const walk = (parent: string, depth: number) => {
    for (const n of byParent.get(parent) || []) {
      out.push({ node: n, depth });
      walk(n.id, depth + 1);
    }
  };
  walk('', 0);
  return out;
}

export function ProjectDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission, session } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<TabId>('overview');
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  const canUpdate = hasPermission('projects.projects.update');
  const canTransition = hasPermission('projects.projects.transition');
  const canWbs = hasPermission('projects.wbs.manage');
  const canTasks = hasPermission('projects.tasks.manage');
  const canResources = hasPermission('projects.resources.manage');
  const canBudgets = hasPermission('projects.budgets.manage');
  const canRisks = hasPermission('projects.risks.manage');
  const canChanges = hasPermission('projects.changes.manage');
  const readTasks = hasPermission('projects.tasks.read');
  const readResources = hasPermission('projects.resources.read');
  const readBudgets = hasPermission('projects.budgets.read');

  const q = useQuery({
    queryKey: ['project', id, 'detail'],
    queryFn: () => api<ProjectDetail>(`/projects/${id}`),
    enabled: !!id,
  });
  const tasksQ = useQuery({
    queryKey: ['project', id, 'tasks'],
    queryFn: () => api<Paginated<Task>>(`/projects/tasks?projectId=${id}&pageSize=100`),
    enabled: !!id && readTasks,
  });
  const allocationsQ = useQuery({
    queryKey: ['project', id, 'allocations'],
    queryFn: () => api<Allocation[]>(`/projects/${id}/allocations`),
    enabled: !!id && readResources,
  });
  const budgetsQ = useQuery({
    queryKey: ['project', id, 'budgets'],
    queryFn: () => api<Budget[]>(`/projects/${id}/budgets`),
    enabled: !!id && readBudgets,
  });
  const scheduleQ = useQuery({
    queryKey: ['project', id, 'schedule'],
    queryFn: () => api<Schedule>(`/projects/${id}/schedule`),
    enabled: !!id && readTasks,
  });
  const usersQ = useQuery({
    queryKey: ['users-pick'],
    queryFn: () => api<{ data: UserOption[] }>('/users?pageSize=100'),
    enabled: modal?.kind === 'allocation' && hasPermission('users.read'),
  });

  const act = useMutation({
    mutationFn: (a: ActInput) =>
      api(a.path, {
        method: a.method || 'POST',
        body: a.method === 'DELETE' ? undefined : (a.body ?? {}),
      }),
    onSuccess: async () => {
      setModal(null);
      setConfirm(null);
      setError(null);
      await qc.invalidateQueries({ queryKey: ['project', id] });
      await qc.invalidateQueries({ queryKey: ['projects-list'] });
      await qc.invalidateQueries({ queryKey: ['projects-dashboard'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const p = q.data;
  const wbsRows = useMemo(() => orderWbs(p?.wbsNodes || []), [p?.wbsNodes]);
  const wbsOptions = useMemo(
    () => (p?.wbsNodes || []).map((n) => ({ value: n.id, label: `${n.code} — ${n.name}` })),
    [p?.wbsNodes],
  );

  if (q.isLoading) return <LoadingBlock />;
  if (!p) {
    return (
      <div>
        <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
        <EmptyState title="Projeto não encontrado" />
        <Link className="btn-secondary mt-4 inline-flex" to="/projects/list">
          Voltar
        </Link>
      </div>
    );
  }

  const closed = p.status === 'COMPLETED' || p.status === 'CANCELLED';
  const tasks = tasksQ.data?.data || [];
  const budgets = budgetsQ.data || [];
  const allocations = allocationsQ.data || [];
  const users = usersQ.data?.data || [];
  const sch = scheduleQ.data;

  const openModal = (m: ModalState) => {
    setError(null);
    setModal(m);
  };
  const askConfirm = (c: ConfirmState) => {
    setError(null);
    setConfirm(c);
  };
  const post = (path: string, body?: unknown) => act.mutate({ path, body });

  const askProjectTransition = (to: ProjectStatus) =>
    askConfirm({
      title: PROJECT_TRANSITION_LABELS[to],
      message: (
        <>
          Mudar o status do projeto <strong>{p.number}</strong> de <strong>{statusLabel(p.status)}</strong> para{' '}
          <strong>{statusLabel(to)}</strong>?
          {to === 'COMPLETED' || to === 'CANCELLED' ? ' Esta ação é definitiva.' : ''}
        </>
      ),
      confirmLabel: 'Confirmar',
      danger: to === 'CANCELLED',
      reasonLabel: 'Motivo',
      reasonRequired: to === 'CANCELLED',
      run: (reason) => post(`/projects/${id}/transition`, { toStatus: to, reason: reason || undefined }),
    });

  const tabs: Array<{ id: TabId; label: string; count?: number }> = [
    { id: 'overview', label: 'Visão geral' },
    { id: 'wbs', label: 'WBS', count: p.wbsNodes.length },
    ...(readTasks ? [{ id: 'tasks' as const, label: 'Tarefas', count: tasks.length }] : []),
    { id: 'milestones', label: 'Marcos', count: p.milestones.length },
    { id: 'deliverables', label: 'Entregáveis', count: p.deliverables.length },
    ...(readResources ? [{ id: 'resources' as const, label: 'Recursos', count: allocations.length }] : []),
    ...(readBudgets ? [{ id: 'budget' as const, label: 'Orçamento', count: budgets.length }] : []),
    { id: 'risks', label: 'Riscos, problemas e mudanças' },
    { id: 'contracts', label: 'Contratos', count: p.contractLinks.length },
  ];

  /* ───────────── form field definitions ───────────── */

  const dateOrderError = (v: FormValues, a: string, b: string, msg: string) => {
    const s = optStr(v[a]);
    const e = optStr(v[b]);
    if (s && e && e < s) {
      setError(msg);
      return true;
    }
    return false;
  };

  const userOptions: Array<{ value: string; label: string }> = users.length
    ? users.map((u) => ({ value: u.id, label: u.name || u.email || u.id }))
    : session
      ? [{ value: session.user.id, label: `${session.user.name} (você)` }]
      : [];

  const editFields: FieldDef[] = [
    { name: 'name', label: 'Nome', required: true, maxLength: 255, full: true, defaultValue: p.name },
    {
      name: 'priority',
      label: 'Prioridade',
      type: 'select',
      options: priorityOptions(),
      required: true,
      defaultValue: p.priority,
    },
    { name: 'budgetAmount', label: 'Orçamento', type: 'number', min: 0, defaultValue: p.budgetAmount != null ? String(p.budgetAmount) : '' },
    { name: 'plannedStartDate', label: 'Início previsto', type: 'date', defaultValue: toDateInput(p.plannedStartDate) },
    { name: 'plannedEndDate', label: 'Término previsto', type: 'date', defaultValue: toDateInput(p.plannedEndDate) },
    { name: 'description', label: 'Descrição', type: 'textarea', defaultValue: p.description || '' },
    { name: 'objectives', label: 'Objetivos', type: 'textarea', defaultValue: p.objectives || '' },
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Projetos"
        title={`${p.number} — ${p.name}`}
        description={p.portfolio ? `Portfólio: ${p.portfolio.name}${p.program ? ` · Programa: ${p.program.name}` : ''}` : undefined}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link className="btn-secondary" to="/projects/list">
              Voltar
            </Link>
            {readTasks ? (
              <Link className="btn-secondary" to={`/projects/${id}/schedule`}>
                Cronograma
              </Link>
            ) : null}
            <StatusPill status={p.status} />
            {canUpdate && !closed ? (
              <button className="btn-secondary" type="button" onClick={() => openModal({ kind: 'edit' })}>
                Editar
              </button>
            ) : null}
            {canTransition
              ? PROJECT_TRANSITIONS[p.status].map((to) => (
                  <button
                    key={to}
                    type="button"
                    className={to === 'CANCELLED' ? 'btn-danger' : to === 'DRAFT' || to === 'ON_HOLD' ? 'btn-secondary' : 'btn-primary'}
                    onClick={() => askProjectTransition(to)}
                  >
                    {PROJECT_TRANSITION_LABELS[to]}
                  </button>
                ))
              : null}
          </div>
        }
      />
      <ErrorBanner message={error} />

      <Tabs tabs={tabs} value={tab} onChange={setTab} />

      {/* ───────────── Visão geral ───────────── */}
      {tab === 'overview' ? (
        <div>
          <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <InfoCard label="Status" value={<StatusPill status={p.status} />} />
            <InfoCard label="Prioridade" value={<StatusPill status={p.priority} />} />
            <InfoCard
              label="Progresso"
              value={
                <div>
                  <div className="mb-1">{fmtNumber(p.percentComplete, 0)}%</div>
                  <ProgressBar value={Number(p.percentComplete)} />
                </div>
              }
            />
            <InfoCard label="Orçamento" value={fmtMoney(p.budgetAmount, p.currency)} />
            <InfoCard label="Início previsto" value={fmtDate(p.plannedStartDate)} />
            <InfoCard label="Término previsto" value={fmtDate(p.plannedEndDate)} />
            <InfoCard label="Início real" value={fmtDate(p.actualStartDate)} />
            <InfoCard label="Término real" value={fmtDate(p.actualEndDate)} />
          </div>

          {p.description || p.objectives ? (
            <div className="mb-6 grid gap-3 md:grid-cols-2">
              {p.description ? <InfoCard label="Descrição" value={<span className="whitespace-pre-wrap font-normal">{p.description}</span>} /> : null}
              {p.objectives ? <InfoCard label="Objetivos" value={<span className="whitespace-pre-wrap font-normal">{p.objectives}</span>} /> : null}
            </div>
          ) : null}

          {readTasks ? (
            <Section
              title="Resumo do cronograma"
              actions={
                <Link className="btn-secondary py-1 text-xs" to={`/projects/${id}/schedule`}>
                  Abrir cronograma
                </Link>
              }
            >
              {scheduleQ.isLoading ? <LoadingBlock label="Carregando cronograma..." /> : null}
              {scheduleQ.isError ? <ErrorBanner message={queryErrorMessage(scheduleQ.error)} /> : null}
              {sch ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <InfoCard label="Tarefas" value={sch.tasks.length} />
                  <InfoCard
                    label="Tarefas atrasadas"
                    value={<span className={sch.tasks.some((t) => t.overdue) ? 'text-danger' : ''}>{sch.tasks.filter((t) => t.overdue).length}</span>}
                  />
                  <InfoCard
                    label="Marcos atrasados"
                    value={<span className={sch.milestones.some((m) => m.late) ? 'text-danger' : ''}>{sch.milestones.filter((m) => m.late).length}</span>}
                  />
                  <InfoCard label="Janela planejada" value={`${fmtDate(sch.range.start)} → ${fmtDate(sch.range.end)}`} />
                </div>
              ) : null}
            </Section>
          ) : null}

          <Section title="Histórico de status">
            {p.statusHistory.length ? (
              <Table heads={['Data', 'De', 'Para', 'Motivo']}>
                {p.statusHistory.map((h) => (
                  <tr key={h.id}>
                    <td>{fmtDateTime(h.createdAt)}</td>
                    <td>{h.fromStatus ? <StatusPill status={h.fromStatus} /> : '—'}</td>
                    <td>
                      <StatusPill status={h.toStatus} />
                    </td>
                    <td>{h.reason || '—'}</td>
                  </tr>
                ))}
              </Table>
            ) : (
              <InlineEmpty>Sem histórico registrado.</InlineEmpty>
            )}
          </Section>
        </div>
      ) : null}

      {/* ───────────── WBS ───────────── */}
      {tab === 'wbs' ? (
        <Section
          title="Estrutura analítica (WBS)"
          actions={
            canWbs && !closed ? (
              <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'wbs' })}>
                Novo nó WBS
              </button>
            ) : null
          }
        >
          {wbsRows.length ? (
            <Table heads={['Código', 'Nome', 'Tipo', 'Período', 'Esforço (h)', 'Tarefas', '']}>
              {wbsRows.map(({ node, depth }) => (
                <tr key={node.id}>
                  <td className="font-mono text-xs">{node.code}</td>
                  <td style={{ paddingLeft: `${1 + depth * 1.25}rem` }}>{node.name}</td>
                  <td>{WBS_TYPE_LABELS[node.nodeType] || node.nodeType}</td>
                  <td>
                    {fmtDate(node.plannedStartDate)} → {fmtDate(node.plannedEndDate)}
                  </td>
                  <td>{fmtNumber(node.effortHours)}</td>
                  <td>{node._count?.tasks ?? 0}</td>
                  <td className="text-right">
                    {canWbs && !closed ? (
                      <button
                        className="btn-ghost px-2 py-1 text-xs text-danger"
                        type="button"
                        onClick={() =>
                          askConfirm({
                            title: 'Excluir nó WBS',
                            message: `Excluir o nó ${node.code} — ${node.name}? Nós com filhos ou tarefas vinculadas podem ser recusados pelo servidor.`,
                            confirmLabel: 'Excluir',
                            danger: true,
                            run: () => act.mutate({ path: `/projects/wbs/${node.id}`, method: 'DELETE' }),
                          })
                        }
                      >
                        Excluir
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <InlineEmpty>Nenhum nó WBS cadastrado.</InlineEmpty>
          )}
        </Section>
      ) : null}

      {/* ───────────── Tarefas ───────────── */}
      {tab === 'tasks' ? (
        <Section
          title="Tarefas"
          actions={
            <>
              <Link className="btn-secondary" to={`/projects/tasks?projectId=${id}`}>
                Quadro kanban
              </Link>
              {canTasks && !closed ? (
                <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'task' })}>
                  Nova tarefa
                </button>
              ) : null}
            </>
          }
        >
          {tasksQ.isLoading ? <LoadingBlock /> : null}
          {tasksQ.isError ? <ErrorBanner message={queryErrorMessage(tasksQ.error)} /> : null}
          {!tasksQ.isLoading && !tasks.length ? <InlineEmpty>Nenhuma tarefa neste projeto.</InlineEmpty> : null}
          {tasks.length ? (
            <Table heads={['Número', 'Título', 'Status', 'Prioridade', 'Término', 'Horas (real/est.)', 'Ações']}>
              {tasks.map((t) => (
                <tr key={t.id}>
                  <td className="font-mono text-xs">{t.number}</td>
                  <td>{t.title}</td>
                  <td>
                    <StatusPill status={t.status} />
                  </td>
                  <td>
                    <StatusPill status={t.priority} />
                  </td>
                  <td>{fmtDate(t.plannedEndDate)}</td>
                  <td>
                    {fmtNumber(t.actualHours)} / {fmtNumber(t.estimateHours)}
                  </td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      {canTasks
                        ? TASK_TRANSITIONS[t.status].map((to) => (
                            <button
                              key={to}
                              type="button"
                              className="btn-secondary px-2 py-1 text-xs"
                              onClick={() => {
                                const run = (reason: string) =>
                                  act.mutate({
                                    path: `/projects/tasks/${t.id}/transition`,
                                    body: { toStatus: to, reason: reason || undefined },
                                  });
                                if (to === 'DONE' || to === 'CANCELLED') {
                                  askConfirm({
                                    title: `${statusLabel(to)}: ${t.number}`,
                                    message: `Mover a tarefa "${t.title}" para ${statusLabel(to)}? Esta ação é definitiva.`,
                                    confirmLabel: 'Confirmar',
                                    danger: to === 'CANCELLED',
                                    reasonLabel: 'Motivo (opcional)',
                                    run,
                                  });
                                } else {
                                  run('');
                                }
                              }}
                            >
                              {statusLabel(to)}
                            </button>
                          ))
                        : null}
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
          ) : null}
        </Section>
      ) : null}

      {/* ───────────── Marcos ───────────── */}
      {tab === 'milestones' ? (
        <Section
          title="Marcos"
          actions={
            canUpdate && !closed ? (
              <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'milestone' })}>
                Novo marco
              </button>
            ) : null
          }
        >
          {p.milestones.length ? (
            <Table heads={['Marco', 'Previsto', 'Realizado', 'Situação', '']}>
              {p.milestones.map((m) => {
                const late = !m.reached && new Date(m.plannedDate) < new Date(new Date().toISOString().slice(0, 10));
                return (
                  <tr key={m.id}>
                    <td>{m.name}</td>
                    <td className={late ? 'font-medium text-danger' : ''}>{fmtDate(m.plannedDate)}</td>
                    <td>{fmtDate(m.actualDate)}</td>
                    <td>{m.reached ? <span className="badge-active">Atingido</span> : late ? <span className="badge-inactive">Atrasado</span> : <span className="badge-neutral">Pendente</span>}</td>
                    <td className="text-right">
                      {canUpdate && !m.reached && !closed ? (
                        <button
                          className="btn-secondary px-2 py-1 text-xs"
                          type="button"
                          onClick={() =>
                            askConfirm({
                              title: 'Marcar marco como atingido',
                              message: `Confirmar que o marco "${m.name}" foi atingido hoje?`,
                              confirmLabel: 'Confirmar',
                              run: () => post(`/projects/milestones/${m.id}/reach`, {}),
                            })
                          }
                        >
                          Marcar atingido
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </Table>
          ) : (
            <InlineEmpty>Nenhum marco cadastrado.</InlineEmpty>
          )}
        </Section>
      ) : null}

      {/* ───────────── Entregáveis ───────────── */}
      {tab === 'deliverables' ? (
        <Section
          title="Entregáveis"
          actions={
            canUpdate && !closed ? (
              <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'deliverable' })}>
                Novo entregável
              </button>
            ) : null
          }
        >
          {p.deliverables.length ? (
            <Table heads={['Entregável', 'Prazo', 'Concluído em', 'Status', '']}>
              {p.deliverables.map((d) => (
                <tr key={d.id}>
                  <td>{d.name}</td>
                  <td>{fmtDate(d.dueDate)}</td>
                  <td>{fmtDate(d.completedAt)}</td>
                  <td>
                    <StatusPill status={d.completedAt ? 'COMPLETED' : d.status || 'PENDING'} />
                  </td>
                  <td className="text-right">
                    {canUpdate && !d.completedAt && !closed ? (
                      <button
                        className="btn-secondary px-2 py-1 text-xs"
                        type="button"
                        onClick={() =>
                          askConfirm({
                            title: 'Concluir entregável',
                            message: `Marcar "${d.name}" como concluído?`,
                            confirmLabel: 'Concluir',
                            run: () => post(`/projects/deliverables/${d.id}/complete`),
                          })
                        }
                      >
                        Concluir
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <InlineEmpty>Nenhum entregável cadastrado.</InlineEmpty>
          )}
        </Section>
      ) : null}

      {/* ───────────── Recursos ───────────── */}
      {tab === 'resources' ? (
        <Section
          title="Recursos alocados"
          actions={
            canResources && !closed ? (
              <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'allocation' })}>
                Nova alocação
              </button>
            ) : null
          }
        >
          {allocationsQ.isLoading ? <LoadingBlock /> : null}
          {allocationsQ.isError ? <ErrorBanner message={queryErrorMessage(allocationsQ.error)} /> : null}
          {!allocationsQ.isLoading && !allocations.length ? <InlineEmpty>Nenhuma alocação registrada.</InlineEmpty> : null}
          {allocations.length ? (
            <Table heads={['Usuário', 'Papel', 'Horas planejadas', 'Horas alocadas', 'Horas aprovadas', 'Período', 'Custo/h']}>
              {allocations.map((a) => (
                <tr key={a.id}>
                  <td className="font-mono text-xs">{a.userId.slice(0, 8)}</td>
                  <td>{a.roleName || '—'}</td>
                  <td>{fmtNumber(a.plannedHours)}</td>
                  <td>{fmtNumber(a.allocatedHours)}</td>
                  <td>{fmtNumber(a.approvedHours)}</td>
                  <td>
                    {fmtDate(a.startDate)} → {fmtDate(a.endDate)}
                  </td>
                  <td>{fmtMoney(a.hourlyCost, p.currency)}</td>
                </tr>
              ))}
            </Table>
          ) : null}
        </Section>
      ) : null}

      {/* ───────────── Orçamento ───────────── */}
      {tab === 'budget' ? (
        <Section
          title="Orçamento"
          actions={
            canBudgets && !closed ? (
              <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'budget' })}>
                Novo orçamento
              </button>
            ) : null
          }
        >
          {budgetsQ.isLoading ? <LoadingBlock /> : null}
          {budgetsQ.isError ? <ErrorBanner message={queryErrorMessage(budgetsQ.error)} /> : null}
          {!budgetsQ.isLoading && !budgets.length ? <InlineEmpty>Nenhum orçamento cadastrado.</InlineEmpty> : null}
          <div className="space-y-4">
            {budgets.map((b) => (
              <div key={b.id} className="card-panel p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-medium text-ink">
                    {b.name} <span className="text-ink-faint">v{b.version}</span>{' '}
                    {b.isActive ? <span className="badge-active">Vigente</span> : <span className="badge-neutral">Histórico</span>}
                  </div>
                  {canBudgets && b.isActive && !closed ? (
                    <button className="btn-secondary px-2 py-1 text-xs" type="button" onClick={() => openModal({ kind: 'revise', budget: b })}>
                      Revisar orçamento
                    </button>
                  ) : null}
                </div>
                <div className="mb-3 grid gap-3 sm:grid-cols-3">
                  <InfoCard label="Planejado" value={fmtMoney(b.totalPlanned, b.currency)} />
                  <InfoCard label="Realizado" value={fmtMoney(b.totalActual, b.currency)} />
                  <InfoCard label="Variação" value={fmtMoney(b.variance, b.currency)} />
                </div>
                {b.lines.length ? (
                  <Table heads={['Categoria', 'Planejado', 'Realizado']}>
                    {b.lines.map((l) => (
                      <tr key={l.id}>
                        <td>{l.category}</td>
                        <td>{fmtMoney(l.plannedAmount, b.currency)}</td>
                        <td>{fmtMoney(l.actualAmount, b.currency)}</td>
                      </tr>
                    ))}
                  </Table>
                ) : null}
                {b.revisions?.length ? (
                  <div className="mt-3 text-xs text-ink-muted">
                    Revisões:{' '}
                    {b.revisions.map((r) => `${fmtDate(r.createdAt)} (${fmtMoney(r.previousTotal, b.currency)} → ${fmtMoney(r.newTotal, b.currency)}: ${r.reason || '—'})`).join(' · ')}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      {/* ───────────── Riscos / problemas / mudanças ───────────── */}
      {tab === 'risks' ? (
        <div>
          <Section
            title="Riscos"
            actions={
              canRisks && !closed ? (
                <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'risk' })}>
                  Novo risco
                </button>
              ) : null
            }
          >
            {p.risks.length ? (
              <Table heads={['Risco', 'Prob.', 'Impacto', 'Severidade', 'Status', 'Ações']}>
                {p.risks.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {r.title}
                      {r.mitigation ? <div className="text-xs text-ink-faint">Mitigação: {r.mitigation}</div> : null}
                    </td>
                    <td>{r.probability}</td>
                    <td>{r.impact}</td>
                    <td className={r.severity >= 15 ? 'font-semibold text-danger' : ''}>{r.severity}</td>
                    <td>
                      <StatusPill status={r.status} />
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {canRisks
                          ? RISK_TRANSITIONS[r.status].map((to) => (
                              <button
                                key={to}
                                type="button"
                                className="btn-secondary px-2 py-1 text-xs"
                                onClick={() => post(`/projects/risks/${r.id}/transition`, { toStatus: to })}
                              >
                                {statusLabel(to)}
                              </button>
                            ))
                          : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <InlineEmpty>Nenhum risco registrado.</InlineEmpty>
            )}
          </Section>

          <Section
            title="Problemas"
            actions={
              canRisks && !closed ? (
                <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'issue' })}>
                  Novo problema
                </button>
              ) : null
            }
          >
            {p.issues.length ? (
              <Table heads={['Problema', 'Status', 'Ações']}>
                {p.issues.map((i) => (
                  <tr key={i.id}>
                    <td>
                      {i.title}
                      {i.description ? <div className="text-xs text-ink-faint">{i.description}</div> : null}
                    </td>
                    <td>
                      <StatusPill status={i.status} />
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {canRisks
                          ? ISSUE_TRANSITIONS[i.status].map((to) => (
                              <button
                                key={to}
                                type="button"
                                className="btn-secondary px-2 py-1 text-xs"
                                onClick={() => post(`/projects/issues/${i.id}/transition`, { toStatus: to })}
                              >
                                {statusLabel(to)}
                              </button>
                            ))
                          : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <InlineEmpty>Nenhum problema registrado.</InlineEmpty>
            )}
          </Section>

          <Section
            title="Solicitações de mudança"
            actions={
              canChanges && !closed ? (
                <button className="btn-primary" type="button" onClick={() => openModal({ kind: 'change' })}>
                  Nova solicitação
                </button>
              ) : null
            }
          >
            {p.changeRequests.length ? (
              <Table heads={['Solicitação', 'Impacto orçamento', 'Status', 'Ações']}>
                {p.changeRequests.map((c) => (
                  <tr key={c.id}>
                    <td>
                      {c.title}
                      <div className="text-xs text-ink-faint">{c.justification}</div>
                    </td>
                    <td>{fmtMoney(c.impactBudget, p.currency)}</td>
                    <td>
                      <StatusPill status={c.status} />
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {canChanges
                          ? CHANGE_TRANSITIONS[c.status].map((to) => (
                              <button
                                key={to}
                                type="button"
                                className="btn-secondary px-2 py-1 text-xs"
                                onClick={() => {
                                  const run = () => post(`/projects/change-requests/${c.id}/transition`, { toStatus: to });
                                  if (to === 'APPROVED' || to === 'REJECTED' || to === 'IMPLEMENTED') {
                                    askConfirm({
                                      title: `${statusLabel(to)}: ${c.title}`,
                                      message: `Confirmar a mudança de status da solicitação para ${statusLabel(to)}?`,
                                      confirmLabel: 'Confirmar',
                                      danger: to === 'REJECTED',
                                      run,
                                    });
                                  } else run();
                                }}
                              >
                                {statusLabel(to)}
                              </button>
                            ))
                          : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <InlineEmpty>Nenhuma solicitação de mudança.</InlineEmpty>
            )}
          </Section>
        </div>
      ) : null}

      {/* ───────────── Contratos vinculados ───────────── */}
      {tab === 'contracts' ? (
        <Section title="Contratos vinculados">
          {p.contractLinks.length ? (
            <Table heads={['Contrato', 'Título', 'Tipo de vínculo', 'Valor', 'Término', 'Status']}>
              {p.contractLinks.map((l) => (
                <tr key={l.id}>
                  <td className="font-mono text-xs">
                    {hasPermission('contracts.contracts.read') ? (
                      <Link className="text-accent hover:underline" to={`/contracts/${l.contract.id}`}>
                        {l.contract.number}
                      </Link>
                    ) : (
                      l.contract.number
                    )}
                  </td>
                  <td>{l.contract.title}</td>
                  <td>{l.linkType}</td>
                  <td>{fmtMoney(l.contract.totalValue)}</td>
                  <td>{fmtDate(l.contract.endDate)}</td>
                  <td>
                    <StatusPill status={l.contract.status} />
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <InlineEmpty>Nenhum contrato vinculado. Os vínculos são criados a partir do contrato.</InlineEmpty>
          )}
        </Section>
      ) : null}

      {/* ───────────── modals ───────────── */}
      <ConfirmModal
        open={!!confirm}
        title={confirm?.title || ''}
        message={confirm?.message}
        confirmLabel={confirm?.confirmLabel}
        danger={confirm?.danger}
        reasonLabel={confirm?.reasonLabel}
        reasonRequired={confirm?.reasonRequired}
        pending={act.isPending}
        error={error}
        onClose={() => setConfirm(null)}
        onConfirm={(reason) => confirm?.run(reason)}
      />

      <FormModal
        open={modal?.kind === 'edit'}
        title="Editar projeto"
        idPrefix="pe"
        size="xl"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={editFields}
        onSubmit={(v) => {
          if (dateOrderError(v, 'plannedStartDate', 'plannedEndDate', 'O término previsto deve ser igual ou posterior ao início previsto.')) return;
          act.mutate({
            path: `/projects/${id}`,
            method: 'PATCH',
            body: {
              name: v.name.trim(),
              priority: v.priority || undefined,
              budgetAmount: optNum(v.budgetAmount),
              plannedStartDate: optStr(v.plannedStartDate),
              plannedEndDate: optStr(v.plannedEndDate),
              description: optStr(v.description),
              objectives: optStr(v.objectives),
            },
          });
        }}
      />

      <FormModal
        open={modal?.kind === 'wbs'}
        title="Novo nó WBS"
        idPrefix="wbs"
        submitLabel="Criar nó"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'code', label: 'Código', required: true, maxLength: 40 },
          { name: 'name', label: 'Nome', required: true, maxLength: 255 },
          {
            name: 'nodeType',
            label: 'Tipo',
            type: 'select',
            required: true,
            defaultValue: 'WORK_PACKAGE',
            options: Object.entries(WBS_TYPE_LABELS).map(([value, label]) => ({ value, label })),
          },
          { name: 'parentId', label: 'Nó pai', type: 'select', options: wbsOptions },
          { name: 'plannedStartDate', label: 'Início previsto', type: 'date' },
          { name: 'plannedEndDate', label: 'Término previsto', type: 'date' },
          { name: 'effortHours', label: 'Esforço (horas)', type: 'number', min: 0 },
          { name: 'description', label: 'Descrição', type: 'textarea' },
          { name: 'completionCriteria', label: 'Critério de conclusão', type: 'textarea' },
        ]}
        onSubmit={(v) => {
          if (dateOrderError(v, 'plannedStartDate', 'plannedEndDate', 'O término previsto deve ser igual ou posterior ao início previsto.')) return;
          post(`/projects/${id}/wbs`, {
            code: v.code.trim(),
            name: v.name.trim(),
            nodeType: v.nodeType,
            parentId: optStr(v.parentId),
            plannedStartDate: optStr(v.plannedStartDate),
            plannedEndDate: optStr(v.plannedEndDate),
            effortHours: optNum(v.effortHours),
            description: optStr(v.description),
            completionCriteria: optStr(v.completionCriteria),
          });
        }}
      />

      <FormModal
        open={modal?.kind === 'task'}
        title="Nova tarefa"
        idPrefix="tk"
        submitLabel="Criar tarefa"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'title', label: 'Título', required: true, maxLength: 255, full: true },
          { name: 'priority', label: 'Prioridade', type: 'select', options: priorityOptions(), required: true, defaultValue: 'MEDIUM' },
          { name: 'wbsNodeId', label: 'Nó WBS', type: 'select', options: wbsOptions },
          { name: 'plannedStartDate', label: 'Início previsto', type: 'date' },
          { name: 'plannedEndDate', label: 'Término previsto', type: 'date' },
          { name: 'estimateHours', label: 'Estimativa (horas)', type: 'number', min: 0 },
          { name: 'description', label: 'Descrição', type: 'textarea' },
        ]}
        onSubmit={(v) => {
          if (dateOrderError(v, 'plannedStartDate', 'plannedEndDate', 'O término previsto deve ser igual ou posterior ao início previsto.')) return;
          post('/projects/tasks', {
            projectId: id,
            title: v.title.trim(),
            priority: v.priority || undefined,
            wbsNodeId: optStr(v.wbsNodeId),
            plannedStartDate: optStr(v.plannedStartDate),
            plannedEndDate: optStr(v.plannedEndDate),
            estimateHours: optNum(v.estimateHours),
            description: optStr(v.description),
          });
        }}
      />

      <FormModal
        open={modal?.kind === 'milestone'}
        title="Novo marco"
        idPrefix="ms"
        submitLabel="Criar marco"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'name', label: 'Nome', required: true, maxLength: 255 },
          { name: 'plannedDate', label: 'Data prevista', type: 'date', required: true },
          { name: 'description', label: 'Descrição', type: 'textarea' },
          { name: 'acceptanceCriteria', label: 'Critério de aceite', type: 'textarea' },
        ]}
        onSubmit={(v) =>
          post(`/projects/${id}/milestones`, {
            name: v.name.trim(),
            plannedDate: v.plannedDate,
            description: optStr(v.description),
            acceptanceCriteria: optStr(v.acceptanceCriteria),
          })
        }
      />

      <FormModal
        open={modal?.kind === 'deliverable'}
        title="Novo entregável"
        idPrefix="dl"
        submitLabel="Criar entregável"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'name', label: 'Nome', required: true, maxLength: 255 },
          { name: 'dueDate', label: 'Prazo', type: 'date' },
          { name: 'wbsNodeId', label: 'Nó WBS', type: 'select', options: wbsOptions, full: true },
          { name: 'description', label: 'Descrição', type: 'textarea' },
          { name: 'acceptanceCriteria', label: 'Critério de aceite', type: 'textarea' },
        ]}
        onSubmit={(v) =>
          post(`/projects/${id}/deliverables`, {
            name: v.name.trim(),
            dueDate: optStr(v.dueDate),
            wbsNodeId: optStr(v.wbsNodeId),
            description: optStr(v.description),
            acceptanceCriteria: optStr(v.acceptanceCriteria),
          })
        }
      />

      <FormModal
        open={modal?.kind === 'allocation'}
        title="Nova alocação de recurso"
        idPrefix="al"
        submitLabel="Alocar"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          {
            name: 'userId',
            label: 'Usuário',
            type: 'select',
            required: true,
            options: userOptions,
            defaultValue: session?.user.id || '',
            full: true,
          },
          { name: 'roleName', label: 'Papel', maxLength: 120 },
          { name: 'hourlyCost', label: 'Custo por hora', type: 'number', min: 0 },
          { name: 'plannedHours', label: 'Horas planejadas', type: 'number', min: 0 },
          { name: 'allocatedHours', label: 'Horas alocadas', type: 'number', min: 0 },
          { name: 'startDate', label: 'Início', type: 'date' },
          { name: 'endDate', label: 'Fim', type: 'date' },
        ]}
        onSubmit={(v) => {
          if (dateOrderError(v, 'startDate', 'endDate', 'A data final deve ser igual ou posterior à inicial.')) return;
          post(`/projects/${id}/allocations`, {
            userId: v.userId,
            roleName: optStr(v.roleName),
            hourlyCost: optNum(v.hourlyCost),
            plannedHours: optNum(v.plannedHours),
            allocatedHours: optNum(v.allocatedHours),
            startDate: optStr(v.startDate),
            endDate: optStr(v.endDate),
          });
        }}
      />

      <FormModal
        open={modal?.kind === 'budget'}
        title="Novo orçamento"
        idPrefix="bg"
        submitLabel="Criar orçamento"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'name', label: 'Nome', required: true, maxLength: 120, defaultValue: 'Orçamento base' },
          { name: 'totalPlanned', label: 'Total planejado', type: 'number', min: 0, required: true },
          { name: 'currency', label: 'Moeda', defaultValue: p.currency, maxLength: 3, pattern: /^[A-Za-z]{3}$/, patternMessage: 'Moeda: use 3 letras (ex.: BRL).' },
          { name: 'notes', label: 'Observações', type: 'textarea' },
        ]}
        onSubmit={(v) =>
          post(`/projects/${id}/budgets`, {
            name: v.name.trim(),
            totalPlanned: optNum(v.totalPlanned),
            currency: optStr(v.currency)?.toUpperCase(),
            notes: optStr(v.notes),
          })
        }
      />

      <FormModal
        open={modal?.kind === 'revise'}
        title="Revisar orçamento"
        idPrefix="rv"
        submitLabel="Registrar revisão"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          {
            name: 'newTotal',
            label: 'Novo total',
            type: 'number',
            min: 0,
            required: true,
            defaultValue: modal?.kind === 'revise' ? String(modal.budget.totalPlanned) : '',
          },
          { name: 'reason', label: 'Motivo da revisão', type: 'textarea', required: true },
        ]}
        onSubmit={(v) => {
          if (modal?.kind !== 'revise') return;
          post(`/projects/budgets/${modal.budget.id}/revise`, {
            newTotal: optNum(v.newTotal),
            reason: v.reason.trim(),
          });
        }}
      />

      <FormModal
        open={modal?.kind === 'risk'}
        title="Novo risco"
        idPrefix="rk"
        submitLabel="Registrar risco"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'title', label: 'Título', required: true, maxLength: 255, full: true },
          { name: 'probability', label: 'Probabilidade (1-5)', type: 'number', min: 1, max: 5, step: '1', defaultValue: '3', required: true },
          { name: 'impact', label: 'Impacto (1-5)', type: 'number', min: 1, max: 5, step: '1', defaultValue: '3', required: true },
          { name: 'mitigation', label: 'Mitigação', type: 'textarea' },
          { name: 'description', label: 'Descrição', type: 'textarea' },
        ]}
        onSubmit={(v) =>
          post(`/projects/${id}/risks`, {
            title: v.title.trim(),
            probability: Math.round(optNum(v.probability) ?? 3),
            impact: Math.round(optNum(v.impact) ?? 3),
            mitigation: optStr(v.mitigation),
            description: optStr(v.description),
          })
        }
      />

      <FormModal
        open={modal?.kind === 'issue'}
        title="Novo problema"
        idPrefix="is"
        submitLabel="Registrar problema"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'title', label: 'Título', required: true, maxLength: 255, full: true },
          { name: 'description', label: 'Descrição', type: 'textarea' },
        ]}
        onSubmit={(v) => post(`/projects/${id}/issues`, { title: v.title.trim(), description: optStr(v.description) })}
      />

      <FormModal
        open={modal?.kind === 'change'}
        title="Nova solicitação de mudança"
        idPrefix="cr"
        submitLabel="Registrar solicitação"
        pending={act.isPending}
        error={error}
        onClose={() => setModal(null)}
        fields={[
          { name: 'title', label: 'Título', required: true, maxLength: 255, full: true },
          { name: 'justification', label: 'Justificativa', type: 'textarea', required: true },
          { name: 'impactScope', label: 'Impacto no escopo', type: 'textarea' },
          { name: 'impactSchedule', label: 'Impacto no prazo', type: 'textarea' },
          { name: 'impactBudget', label: 'Impacto no orçamento', type: 'number' },
        ]}
        onSubmit={(v) =>
          post(`/projects/${id}/change-requests`, {
            title: v.title.trim(),
            justification: v.justification.trim(),
            impactScope: optStr(v.impactScope),
            impactSchedule: optStr(v.impactSchedule),
            impactBudget: optNum(v.impactBudget),
          })
        }
      />
    </div>
  );
}
