import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { fmtDate, fmtMoney, fmtNumber, ProgressBar, Section, StatusPill } from '../../components/module-ui';
import { PROJECT_STATUSES, type ProjectsDashboard } from './project-types';

export function ProjectsDashboardPage() {
  const { hasPermission } = useAuth();
  const q = useQuery({
    queryKey: ['projects-dashboard'],
    queryFn: () => api<ProjectsDashboard>('/projects/dashboard'),
  });
  const d = q.data;

  return (
    <div>
      <PageHeader
        eyebrow="Projetos"
        title="Dashboard de projetos"
        description="Visão geral de projetos, tarefas, apontamentos, riscos e orçamento do contexto ativo."
        actions={
          <>
            {hasPermission('projects.projects.read') ? (
              <Link className="btn-secondary" to="/projects/list">
                Projetos
              </Link>
            ) : null}
            {hasPermission('projects.tasks.read') ? (
              <Link className="btn-secondary" to="/projects/tasks">
                Tarefas
              </Link>
            ) : null}
          </>
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {q.isError ? <EmptyState title="Dashboard indisponível" /> : null}
      {d ? (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Total de projetos" value={d.totalProjects} />
            <KpiCard label="Projetos atrasados" value={d.overdueProjects.count} emphasis={d.overdueProjects.count > 0} />
            <KpiCard label="Tarefas abertas" value={d.openTasks} />
            <KpiCard label="Tarefas atrasadas" value={d.overdueTasks} emphasis={d.overdueTasks > 0} />
            <KpiCard label="Apontamentos pendentes" value={d.pendingTimesheets} sub="Aguardando aprovação" />
            <KpiCard label="Riscos críticos" value={d.criticalRisks} emphasis={d.criticalRisks > 0} />
            <KpiCard label="Orçamento planejado" value={fmtMoney(d.budget.planned)} />
            <KpiCard
              label="Realizado"
              value={fmtMoney(d.budget.actual)}
              sub={`Variação: ${fmtMoney(d.budget.variance)}`}
            />
          </div>

          <Section title="Projetos por status">
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
              {PROJECT_STATUSES.map((s) => (
                <div key={s} className="card-panel p-3 text-sm">
                  <StatusPill status={s} />
                  <div className="mt-2 font-display text-2xl font-semibold tabular-nums text-ink">
                    {d.projectsByStatus[s] ?? 0}
                  </div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Projetos atrasados">
            {d.overdueProjects.items.length ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Número</th>
                      <th>Projeto</th>
                      <th>Status</th>
                      <th>Término previsto</th>
                      <th className="w-40">Progresso</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.overdueProjects.items.map((p) => (
                      <tr key={p.id}>
                        <td className="font-mono text-xs">
                          <Link className="text-accent hover:underline" to={`/projects/${p.id}`}>
                            {p.number}
                          </Link>
                        </td>
                        <td>{p.name}</td>
                        <td>
                          <StatusPill status={p.status} />
                        </td>
                        <td className="font-medium text-danger">{fmtDate(p.plannedEndDate)}</td>
                        <td>
                          <ProgressBar value={Number(p.percentComplete)} />
                          <span className="text-xs text-ink-faint">{fmtNumber(p.percentComplete, 0)}%</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="Nenhum projeto atrasado" hint="Todos os projetos abertos estão dentro do prazo planejado." />
            )}
          </Section>
        </>
      ) : null}
    </div>
  );
}
