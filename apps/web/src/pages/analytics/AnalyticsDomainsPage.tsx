import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Eye, Lock, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { Select } from '../../components/Select';
import {
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  Modal,
  PageHeader,
} from '../../components/ui';
import { queryErrorMessage } from '../../lib/query-errors';
import { AnalyticsFilterBar, AnalyticsKpiCard } from './AnalyticsComponents';
import {
  ANALYTICS_DOMAIN_OPTIONS,
  AnalyticalReportResponse,
  AnalyticsFilterState,
  buildAnalyticsQueryString,
  defaultAnalyticsFilters,
  DomainAnalyticsResponse,
  ExecutiveResponse,
  formatDateTimeBr,
  formatMoneyBrl,
  valueTypeBadgeClass,
  valueTypeLabel,
} from './analytics-helpers';

export function AnalyticsDomainsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialDomain = searchParams.get('domain') || 'COMMERCIAL';
  const [domain, setDomain] = useState(initialDomain);
  const [filters, setFilters] = useState<AnalyticsFilterState>(defaultAnalyticsFilters);
  const [drilldownOpen, setDrilldownOpen] = useState(false);

  const execQuery = useQuery({
    queryKey: ['analytics-filters-meta'],
    queryFn: () => api<ExecutiveResponse>('/analytics/executive'),
  });

  const allowedDomainSet = new Set(execQuery.data?.allowedDomains ?? []);
  const domainOptions = ANALYTICS_DOMAIN_OPTIONS.filter(
    (opt) => allowedDomainSet.size === 0 || allowedDomainSet.has(opt.value),
  );

  const qs = buildAnalyticsQueryString({
    from: filters.from,
    to: filters.to,
    comparePrevious: filters.comparePrevious,
    companyId: filters.companyId,
    branchId: filters.branchId,
  });

  const domainQuery = useQuery({
    queryKey: ['analytics-domain', domain, qs],
    queryFn: () => api<DomainAnalyticsResponse>(`/analytics/domains/${domain}${qs}`),
  });

  const drillQs = buildAnalyticsQueryString({
    domain,
    from: filters.from,
    to: filters.to,
    companyId: filters.companyId,
    branchId: filters.branchId,
    page: 1,
    pageSize: 20,
  });

  const drilldownQuery = useQuery({
    queryKey: ['analytics-drilldown', domain, drillQs],
    queryFn: () => api<AnalyticalReportResponse>(`/analytics/drilldown${drillQs}`),
    enabled: drilldownOpen,
    retry: false,
  });

  const selectDomain = (nextDomain: string) => {
    setDomain(nextDomain);
    setSearchParams({ domain: nextDomain });
  };

  const data = domainQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Análises Setoriais"
        title="BI por Domínio Empresarial"
        description="Indicadores detalhados, séries e quebras gerenciais por módulo, respeitando permissões de origem e isolamento multi-tenant."
        actions={
          data ? (
            <button
              type="button"
              className={data.canDrilldown ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setDrilldownOpen(true)}
            >
              {data.canDrilldown ? <Eye size={15} /> : <Lock size={15} />}
              {data.canDrilldown ? 'Drill-down Operacional' : 'Drill-down Restrito'}
            </button>
          ) : null
        }
      />

      <AnalyticsFilterBar
        filters={filters}
        onChange={setFilters}
        companies={execQuery.data?.filters.companies ?? []}
        branches={execQuery.data?.filters.branches ?? []}
        extra={
          <div className="min-w-[210px] flex-1">
            <label className="mb-1 block text-xs font-medium text-ink-muted">Domínio Analítico</label>
            <Select
              ariaLabel="Selecionar domínio analítico"
              value={domain}
              onChange={selectDomain}
              options={domainOptions}
            />
          </div>
        }
      />

      {data?.syncState ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-4 py-2.5 text-xs text-ink-muted">
          <span>
            Modelo <strong className="text-ink">{data.label}</strong> · Última sincronização:{' '}
            {formatDateTimeBr(data.syncState.lastSyncedAt)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <RefreshCw size={12} />
            Lag: {data.syncState.dataLagSeconds}s · Eventos: {data.syncState.eventsProcessedTotal}
          </span>
        </div>
      ) : null}

      {domainQuery.isLoading ? <LoadingBlock label="Carregando indicadores do domínio..." /> : null}
      {domainQuery.error ? <ErrorBanner message={queryErrorMessage(domainQuery.error)} /> : null}

      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.kpis.map((kpi) => (
              <AnalyticsKpiCard key={`${kpi.domain}-${kpi.key}`} kpi={kpi} />
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {data.breakdowns.map((b) => (
              <div key={b.key} className="card-panel overflow-hidden">
                <div className="border-b border-line px-4 py-3">
                  <h2 className="text-sm font-semibold text-ink">{b.title}</h2>
                </div>
                {b.rows.length === 0 ? (
                  <div className="p-6 text-center text-xs text-ink-muted">
                    Sem movimentações para este agrupamento no período selecionado.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-surface/80 text-[11px] uppercase tracking-wider text-ink-faint">
                        <tr>
                          {b.columns.map((col) => (
                            <th key={col} className="px-4 py-2.5 font-semibold">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line/60">
                        {b.rows.map((row, idx) => {
                          const vals = Object.values(row);
                          return (
                            <tr key={idx} className="hover:bg-surface/40">
                              {vals.map((val, cIdx) => {
                                const keyName = Object.keys(row)[cIdx];
                                const isMoney =
                                  typeof val === 'number' &&
                                  /value|receivable|payable|cost|freight|amount/i.test(keyName);
                                return (
                                  <td key={cIdx} className="px-4 py-2.5 text-ink">
                                    {isMoney ? formatMoneyBrl(val) : String(val)}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      ) : null}

      <Modal
        open={drilldownOpen}
        title={`Drill-down Operacional — ${data?.label ?? domain}`}
        onClose={() => setDrilldownOpen(false)}
        size="xl"
      >
        {drilldownQuery.isLoading ? <LoadingBlock label="Validando permissão de origem e carregando..." /> : null}
        {drilldownQuery.error ? (
          <ErrorBanner message={queryErrorMessage(drilldownQuery.error)} />
        ) : null}
        {drilldownQuery.data ? (
          drilldownQuery.data.items.length === 0 ? (
            <EmptyState
              title="Nenhum registro projetado no período"
              hint="Ajuste o período ou sincronize o domínio analítico."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface text-[11px] uppercase tracking-wider text-ink-faint">
                  <tr>
                    <th className="px-3 py-2">Origem</th>
                    <th className="px-3 py-2">Número</th>
                    <th className="px-3 py-2">Data</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Natureza</th>
                    <th className="px-3 py-2 text-right">Valor Principal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {drilldownQuery.data.items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2 font-medium text-ink">{item.sourceEntityType}</td>
                      <td className="px-3 py-2 text-ink-muted">{item.sourceNumber || item.sourceEntityId.slice(0, 8)}</td>
                      <td className="px-3 py-2 text-ink-muted">{item.bucketDate}</td>
                      <td className="px-3 py-2 text-ink">{item.status}</td>
                      <td className="px-3 py-2">
                        <span className={valueTypeBadgeClass(item.valueType)}>
                          {valueTypeLabel(item.valueType)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-medium text-ink">
                        {formatMoneyBrl(item.amountPrimary)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : null}
      </Modal>
    </div>
  );
}
