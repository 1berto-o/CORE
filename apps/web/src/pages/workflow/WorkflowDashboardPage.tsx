import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import { fmtDateTime, Section } from '../../components/module-ui';
import type { WorkflowDashboardData } from './workflow-types';

export function WorkflowDashboardPage() {
  const { hasPermission } = useAuth();
  const [businessModule, setBusinessModule] = useState('');
  const [status, setStatus] = useState('');

  const qs = new URLSearchParams();
  if (businessModule) qs.set('businessModule', businessModule);
  if (status) qs.set('status', status);

  const q = useQuery({
    queryKey: ['workflow-dashboard', businessModule, status],
    queryFn: () => api<WorkflowDashboardData>(`/workflows/dashboard?${qs.toString()}`),
  });
  const d = q.data;

  return (
    <div>
      <PageHeader
        eyebrow="BPM & Workflows"
        title="Monitoramento de Processos"
        description="Acompanhamento em tempo real de instâncias, aprovações, gargalos e cumprimento de SLA."
        actions={
          <>
            {hasPermission('workflow.definitions.read') ? (
              <Link className="btn-secondary" to="/workflow/catalog">
                Catálogo & Editor
              </Link>
            ) : null}
            {hasPermission('workflow.tasks.read') ? (
              <Link className="btn-primary" to="/workflow/tasks">
                Central de Tarefas
              </Link>
            ) : null}
          </>
        }
      />

      <div className="mb-5 flex flex-wrap gap-3">
        <div className="w-[13rem]">
          <Select
            size="sm"
            ariaLabel="Filtrar módulo"
            value={businessModule}
            onChange={setBusinessModule}
            options={[
              { value: '', label: 'Todos os módulos' },
              { value: 'PURCHASING', label: 'Compras' },
              { value: 'FINANCE', label: 'Financeiro' },
              { value: 'HR', label: 'RH' },
              { value: 'CONTRACTS', label: 'Contratos' },
              { value: 'PROJECTS', label: 'Projetos' },
            ]}
          />
        </div>

        <div className="w-[13rem]">
          <Select
            size="sm"
            ariaLabel="Filtrar estado"
            value={status}
            onChange={setStatus}
            options={[
              { value: '', label: 'Todos os estados' },
              { value: 'RUNNING', label: 'Em execução' },
              { value: 'WAITING', label: 'Aguardando' },
              { value: 'COMPLETED', label: 'Concluído' },
              { value: 'SUSPENDED', label: 'Suspenso' },
              { value: 'FAILED', label: 'Com falha' },
            ]}
          />
        </div>
      </div>

      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {q.isError ? <EmptyState title="Dashboard BPM indisponível" /> : null}

      {d ? (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Processos em andamento" value={d.kpis.inProgress} emphasis={d.kpis.inProgress > 0} />
            <KpiCard label="Processos concluídos" value={d.kpis.completed} />
            <KpiCard label="Suspensos / Com falha" value={`${d.kpis.suspended} / ${d.kpis.failed}`} emphasis={d.kpis.failed > 0} />
            <KpiCard label="Tempo médio execução" value={`${d.kpis.avgDurationMinutes} min`} />
            <KpiCard label="Tarefas pendentes" value={d.kpis.pendingTasks} />
            <KpiCard label="Tarefas atrasadas" value={d.kpis.overdueTasks} emphasis={d.kpis.overdueTasks > 0} />
            <KpiCard label="Aprovações aguardando" value={d.kpis.pendingApprovals} emphasis={d.kpis.pendingApprovals > 0} />
            <KpiCard label="SLA cumprido / violado" value={`${d.kpis.slaMet} / ${d.kpis.slaBreached}`} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Section title="Processos por módulo e categoria">
              <div className="card-panel space-y-3 p-4 text-sm">
                <div className="text-xs font-semibold text-ink-muted">Por Módulo</div>
                {d.byModule.length === 0 ? (
                  <p className="text-xs text-ink-faint">Nenhuma instância registrada.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {d.byModule.map((m) => (
                      <span key={m.module} className="badge-neutral">
                        {m.module}: {m.count}
                      </span>
                    ))}
                  </div>
                )}
                <div className="pt-2 text-xs font-semibold text-ink-muted">Por Categoria</div>
                {d.byCategory.length === 0 ? (
                  <p className="text-xs text-ink-faint">Sem categorias.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {d.byCategory.map((c) => (
                      <span key={c.category} className="badge-neutral">
                        {c.category}: {c.count}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </Section>

            <Section title="Gargalos por etapa">
              <div className="card-panel overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-line text-xs text-ink-faint">
                    <tr>
                      <th className="px-4 py-2.5">Etapa (Nó)</th>
                      <th className="px-4 py-2.5">Abertas</th>
                      <th className="px-4 py-2.5">Atrasadas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/60">
                    {d.bottlenecks.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-4 py-6 text-center text-xs text-ink-muted">
                          Nenhum gargalo aberto no momento.
                        </td>
                      </tr>
                    ) : (
                      d.bottlenecks.map((b) => (
                        <tr key={b.nodeKey}>
                          <td className="px-4 py-2.5 font-mono text-xs text-ink">{b.nodeKey}</td>
                          <td className="px-4 py-2.5 tabular-nums">{b.openCount}</td>
                          <td className="px-4 py-2.5 tabular-nums text-danger">{b.overdueCount}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Section>
          </div>

          <Section title="Atividade recente de execução">
            <div className="card-panel divide-y divide-line/60">
              {d.recentActivity.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-ink-muted">Sem eventos recentes.</div>
              ) : (
                d.recentActivity.map((log) => (
                  <div key={log.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
                    <div>
                      <span className="mr-2 font-mono text-xs text-accent-strong">{log.instance.number}</span>
                      <span className="text-ink">{log.message}</span>
                    </div>
                    <span className="shrink-0 text-xs text-ink-faint">{fmtDateTime(log.createdAt)}</span>
                  </div>
                ))
              )}
            </div>
          </Section>
        </>
      ) : null}
    </div>
  );
}
