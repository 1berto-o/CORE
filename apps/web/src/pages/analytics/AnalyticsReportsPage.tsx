import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Search } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Select } from '../../components/Select';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { queryErrorMessage } from '../../lib/query-errors';
import { AnalyticsFilterBar } from './AnalyticsComponents';
import {
  ANALYTICS_DOMAIN_OPTIONS,
  AnalyticalReportResponse,
  AnalyticsFilterState,
  buildAnalyticsQueryString,
  defaultAnalyticsFilters,
  downloadAnalyticsCsv,
  ExecutiveResponse,
  formatMoneyBrl,
  valueTypeBadgeClass,
  valueTypeLabel,
} from './analytics-helpers';

export function AnalyticsReportsPage() {
  const { hasPermission } = useAuth();
  const [filters, setFilters] = useState<AnalyticsFilterState>(defaultAnalyticsFilters);
  const [domain, setDomain] = useState('');
  const [valueType, setValueType] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const execQuery = useQuery({
    queryKey: ['analytics-filters-meta'],
    queryFn: () => api<ExecutiveResponse>('/analytics/executive'),
  });

  const qs = buildAnalyticsQueryString({
    from: filters.from,
    to: filters.to,
    companyId: filters.companyId,
    branchId: filters.branchId,
    domain,
    valueType,
    search: search.trim(),
    page,
    pageSize: 20,
  });

  const reportQuery = useQuery({
    queryKey: ['analytics-reports', qs],
    queryFn: () => api<AnalyticalReportResponse>(`/analytics/reports${qs}`),
  });

  const canExport = hasPermission('analytics.exports.run');

  const handleExport = async () => {
    setExportError(null);
    setExporting(true);
    try {
      await downloadAnalyticsCsv({
        from: filters.from,
        to: filters.to,
        companyId: filters.companyId,
        branchId: filters.branchId,
        domain,
        valueType,
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Erro ao exportar CSV');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Exploração & Auditoria"
        title="Relatórios Analíticos"
        description="Consulta paginada aos fatos analíticos multi-domínio com filtros por empresa/filial, tipo de valor e exportação CSV auditada."
        actions={
          canExport ? (
            <button
              type="button"
              className="btn-primary"
              disabled={exporting}
              onClick={handleExport}
            >
              <Download size={15} />
              {exporting ? 'Exportando CSV...' : 'Exportar CSV'}
            </button>
          ) : null
        }
      />

      <AnalyticsFilterBar
        filters={filters}
        onChange={(next) => {
          setFilters(next);
          setPage(1);
        }}
        companies={execQuery.data?.filters.companies ?? []}
        branches={execQuery.data?.filters.branches ?? []}
        showCompare={false}
        extra={
          <>
            <div className="min-w-[165px] flex-1">
              <label className="mb-1 block text-xs font-medium text-ink-muted">Domínio</label>
              <Select
                ariaLabel="Filtrar relatório por domínio"
                value={domain}
                onChange={(val) => {
                  setDomain(val);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'Todos autorizados' },
                  ...ANALYTICS_DOMAIN_OPTIONS,
                ]}
              />
            </div>

            <div className="min-w-[140px] flex-1">
              <label className="mb-1 block text-xs font-medium text-ink-muted">Natureza</label>
              <Select
                ariaLabel="Filtrar por natureza do valor"
                value={valueType}
                onChange={(val) => {
                  setValueType(val);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'Todas' },
                  { value: 'REALIZED', label: 'Realizado' },
                  { value: 'FORECAST', label: 'Previsto' },
                  { value: 'ESTIMATED', label: 'Estimado' },
                ]}
              />
            </div>

            <div className="min-w-[180px] flex-1">
              <label className="mb-1 block text-xs font-medium text-ink-muted" htmlFor="bi-rep-search">
                Buscar
              </label>
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-2.5 top-2.5 text-ink-faint" />
                <input
                  id="bi-rep-search"
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Número, parceiro, item..."
                  className="input-field pl-8 text-sm"
                />
              </div>
            </div>
          </>
        }
      />

      {exportError ? <ErrorBanner message={exportError} /> : null}
      {reportQuery.error ? <ErrorBanner message={queryErrorMessage(reportQuery.error)} /> : null}
      {reportQuery.isLoading ? <LoadingBlock label="Consultando data mart analítico..." /> : null}

      {reportQuery.data ? (
        reportQuery.data.items.length === 0 ? (
          <EmptyState
            title="Nenhum registro analítico encontrado"
            hint="Altere os filtros de período, empresa, filial ou domínio."
          />
        ) : (
          <div className="card-panel overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface text-[11px] uppercase tracking-wider text-ink-faint">
                  <tr>
                    <th className="px-4 py-2.5">Domínio</th>
                    <th className="px-4 py-2.5">Fato / Origem</th>
                    <th className="px-4 py-2.5">Ref.</th>
                    <th className="px-4 py-2.5">Data</th>
                    <th className="px-4 py-2.5">Dimensão</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Natureza</th>
                    <th className="px-4 py-2.5 text-right">Valor Principal</th>
                    <th className="px-4 py-2.5 text-right">Qtd</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {reportQuery.data.items.map((item) => (
                    <tr key={item.id} className="hover:bg-surface/40">
                      <td className="px-4 py-2.5 font-semibold text-ink">{item.domain}</td>
                      <td className="px-4 py-2.5 text-ink-muted">{item.factType}</td>
                      <td className="px-4 py-2.5 text-ink">{item.sourceNumber || '—'}</td>
                      <td className="px-4 py-2.5 text-ink-muted">{item.bucketDate}</td>
                      <td className="max-w-[220px] truncate px-4 py-2.5 text-ink-muted">
                        {item.partnerLabel || item.itemLabel || item.departmentLabel || item.categoryLabel || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-ink">{item.status}</td>
                      <td className="px-4 py-2.5">
                        <span className={valueTypeBadgeClass(item.valueType)}>
                          {valueTypeLabel(item.valueType)}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium text-ink">
                        {formatMoneyBrl(item.amountPrimary)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-ink-muted">
                        {item.quantityPrimary}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-xs text-ink-muted">
              <span>
                Total: {reportQuery.data.total} registro(s) · Página {reportQuery.data.page} de{' '}
                {reportQuery.data.totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn-secondary py-1 text-xs"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Anterior
                </button>
                <button
                  type="button"
                  className="btn-secondary py-1 text-xs"
                  disabled={page >= reportQuery.data.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Próxima
                </button>
              </div>
            </div>
          </div>
        )
      ) : null}
    </div>
  );
}
