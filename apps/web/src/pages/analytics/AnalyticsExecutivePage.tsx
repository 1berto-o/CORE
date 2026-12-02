import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  DatabaseZap,
  FileSpreadsheet,
  Layers,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { queryErrorMessage } from '../../lib/query-errors';
import {
  AnalyticsFilterBar,
  AnalyticsKpiCard,
  AnalyticsTrendChart,
} from './AnalyticsComponents';
import {
  AnalyticsFilterState,
  buildAnalyticsQueryString,
  defaultAnalyticsFilters,
  ExecutiveResponse,
  formatDateTimeBr,
} from './analytics-helpers';

export function AnalyticsExecutivePage() {
  const { hasPermission } = useAuth();
  const [filters, setFilters] = useState<AnalyticsFilterState>(defaultAnalyticsFilters);

  const qs = buildAnalyticsQueryString({
    from: filters.from,
    to: filters.to,
    comparePrevious: filters.comparePrevious,
    companyId: filters.companyId,
    branchId: filters.branchId,
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['analytics-executive', qs],
    queryFn: () => api<ExecutiveResponse>(`/analytics/executive${qs}`),
  });

  const canManageOps = hasPermission('analytics.operations.manage');
  const canReports = hasPermission('analytics.reports.read');

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Inteligência Empresarial & BI"
        title="Dashboard Executivo BI"
        description="Indicadores gerenciais consolidados por projeções analíticas assíncronas, separados das tabelas transacionais."
        actions={
          <>
            <Link className="btn-secondary" to="/analytics/domains">
              <Layers size={15} />
              BI por Domínio
            </Link>
            {canReports ? (
              <Link className="btn-secondary" to="/analytics/reports">
                <FileSpreadsheet size={15} />
                Relatórios & CSV
              </Link>
            ) : null}
            {canManageOps ? (
              <Link className="btn-primary" to="/analytics/operations">
                <Activity size={15} />
                Operações & Reconciliação
              </Link>
            ) : null}
          </>
        }
      />

      <AnalyticsFilterBar
        filters={filters}
        onChange={setFilters}
        companies={data?.filters.companies ?? []}
        branches={data?.filters.branches ?? []}
      />

      {data ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-xs text-ink-muted">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-medium text-ink">
              <CheckCircle2 size={14} className="text-success" />
              Última atualização analítica: {formatDateTimeBr(data.freshness.lastSyncedAt)}
            </span>
            <span>Defasagem máxima: {data.freshness.maxLagSeconds}s</span>
            {data.period.compareFrom && data.period.compareTo ? (
              <span>
                Comparando com {data.period.compareFrom} a {data.period.compareTo}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="badge-active">
              Reconciliados: {data.freshness.recentReconciliationMatches}
            </span>
            {data.freshness.recentReconciliationVariances > 0 ? (
              <span className="badge-warn">
                Divergências: {data.freshness.recentReconciliationVariances}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {isLoading ? <LoadingBlock label="Carregando indicadores analíticos..." /> : null}
      {error ? <ErrorBanner message={queryErrorMessage(error)} /> : null}

      {data ? (
        <>
          {data.kpis.length === 0 ? (
            <EmptyState
              icon={<DatabaseZap size={24} />}
              title="Sem projeções ou permissões de domínio disponíveis"
              hint="Execute a sincronização analítica em Operações BI ou verifique as permissões dos domínios atribuídas ao seu papel."
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {data.kpis.map((kpi) => (
                <AnalyticsKpiCard key={`${kpi.domain}-${kpi.key}`} kpi={kpi} />
              ))}
            </div>
          )}

          <AnalyticsTrendChart data={data.timeline} />

          <div className="card-panel p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink">Domínios Corporativos Integrados</h2>
                <p className="text-xs text-ink-muted">
                  Estado de projeção, última atualização e acesso rápido ao BI específico do domínio.
                </p>
              </div>
              <BarChart3 size={18} className="text-ink-faint" />
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {data.domainSummaries.map((d) => (
                <Link
                  key={d.domain}
                  to={`/analytics/domains?domain=${d.domain}`}
                  className="rounded-lg border border-line bg-surface/60 p-3.5 transition-colors hover:border-accent/50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">{d.label}</span>
                    <span
                      className={
                        d.status === 'HEALTHY'
                          ? 'badge-active'
                          : d.status === 'DEGRADED'
                            ? 'badge-inactive'
                            : 'badge-warn'
                      }
                    >
                      {d.status}
                    </span>
                  </div>
                  <div className="mt-2 space-y-0.5 text-xs text-ink-muted">
                    <div>Atualizado: {formatDateTimeBr(d.lastSyncedAt)}</div>
                    <div>
                      Lag: {d.dataLagSeconds}s
                      {d.reconciliationStatus ? ` · ${d.reconciliationStatus}` : ''}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
