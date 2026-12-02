import clsx from 'clsx';
import { Calendar, GitCompareArrows } from 'lucide-react';
import { Select } from '../../components/Select';
import {
  AnalyticsFilterState,
  formatKpiValue,
  formatMoneyBrl,
  KpiDescriptor,
  valueTypeBadgeClass,
  valueTypeLabel,
} from './analytics-helpers';

export function AnalyticsFilterBar({
  filters,
  onChange,
  companies,
  branches,
  showCompare = true,
  extra,
}: {
  filters: AnalyticsFilterState;
  onChange: (next: AnalyticsFilterState) => void;
  companies: Array<{ id: string; name: string }>;
  branches: Array<{ id: string; companyId: string; name: string; code: string }>;
  showCompare?: boolean;
  extra?: React.ReactNode;
}) {
  const filteredBranches = filters.companyId
    ? branches.filter((b) => b.companyId === filters.companyId)
    : branches;

  const applyPreset = (days: number) => {
    const now = new Date();
    const to = now.toISOString().slice(0, 10);
    const from = new Date(now.getTime() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
    onChange({ ...filters, from, to });
  };

  return (
    <div className="card-panel p-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-muted" htmlFor="bi-from">
            De
          </label>
          <div className="relative">
            <Calendar size={14} className="pointer-events-none absolute left-2.5 top-2.5 text-ink-faint" />
            <input
              id="bi-from"
              type="date"
              value={filters.from}
              onChange={(e) => onChange({ ...filters, from: e.target.value })}
              className="input-field pl-8 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-ink-muted" htmlFor="bi-to">
            Até
          </label>
          <input
            id="bi-to"
            type="date"
            value={filters.to}
            onChange={(e) => onChange({ ...filters, to: e.target.value })}
            className="input-field text-sm"
          />
        </div>

        <div className="min-w-[180px] flex-1">
          <label className="mb-1 block text-xs font-medium text-ink-muted">Empresa</label>
          <Select
            ariaLabel="Filtrar por empresa"
            value={filters.companyId}
            onChange={(companyId) => onChange({ ...filters, companyId, branchId: '' })}
            options={[
              { value: '', label: 'Todas as empresas' },
              ...companies.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
        </div>

        <div className="min-w-[170px] flex-1">
          <label className="mb-1 block text-xs font-medium text-ink-muted">Filial</label>
          <Select
            ariaLabel="Filtrar por filial"
            value={filters.branchId}
            onChange={(branchId) => onChange({ ...filters, branchId })}
            options={[
              { value: '', label: 'Todas as filiais' },
              ...filteredBranches.map((b) => ({ value: b.id, label: `${b.code} · ${b.name}` })),
            ]}
          />
        </div>

        {extra}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line/60 pt-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-ink-faint">Atalhos:</span>
          {[
            { label: '7 dias', days: 7 },
            { label: '30 dias', days: 30 },
            { label: '90 dias', days: 90 },
            { label: '365 dias', days: 365 },
          ].map((p) => (
            <button
              key={p.days}
              type="button"
              onClick={() => applyPreset(p.days)}
              className="rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink-muted transition-colors hover:border-accent/50 hover:text-ink"
            >
              {p.label}
            </button>
          ))}
        </div>

        {showCompare ? (
          <button
            type="button"
            onClick={() => onChange({ ...filters, comparePrevious: !filters.comparePrevious })}
            aria-pressed={filters.comparePrevious}
            className={clsx(
              'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
              filters.comparePrevious
                ? 'border-accent/50 bg-accent-soft text-accent'
                : 'border-line bg-surface text-ink-muted hover:text-ink',
            )}
          >
            <GitCompareArrows size={13} />
            Comparar período anterior
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function AnalyticsKpiCard({ kpi }: { kpi: KpiDescriptor }) {
  const hasDelta = kpi.deltaPercent !== undefined && kpi.deltaPercent !== null;
  const deltaPositive = (kpi.deltaPercent ?? 0) >= 0;

  return (
    <div className="kpi-card flex flex-col justify-between gap-2">
      <div className="flex items-start justify-between gap-2">
        <span className="kpi-card-label">{kpi.label}</span>
        <span className={valueTypeBadgeClass(kpi.valueType)}>{valueTypeLabel(kpi.valueType)}</span>
      </div>

      <div className="kpi-card-value">{formatKpiValue(kpi)}</div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <span className="truncate" title={kpi.sourceOrigin}>
          Origem: {kpi.sourceOrigin}
        </span>
        {hasDelta ? (
          <span
            className={clsx(
              'font-semibold',
              deltaPositive ? 'text-success' : 'text-danger',
            )}
          >
            {deltaPositive ? '+' : ''}
            {kpi.deltaPercent?.toFixed(1)}%
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function AnalyticsTrendChart({
  data,
}: {
  data: Array<{
    date: string;
    salesRevenue: number;
    cashInflow: number;
    cashOutflow: number;
    purchasing: number;
    fiscal: number;
  }>;
}) {
  if (!data.length) {
    return (
      <div className="card-panel flex h-56 items-center justify-center p-6 text-sm text-ink-muted">
        Sem séries temporais sincronizadas para o período selecionado.
      </div>
    );
  }

  const sliced = data.slice(-14);
  const maxVal = Math.max(
    1,
    ...sliced.flatMap((d) => [d.salesRevenue, d.cashInflow, d.cashOutflow]),
  );

  return (
    <div className="card-panel p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">Evolução Operacional e Financeira</h2>
          <p className="text-xs text-ink-muted">
            Comparativo diário das projeções realizadas de faturamento, entradas e saídas de caixa.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-accent" />
            Vendas
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-success" />
            Entradas Caixa
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-warn" />
            Saídas Caixa
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="flex min-w-[520px] items-end gap-2 pt-3" style={{ height: '190px' }}>
          {sliced.map((point) => {
            const hSales = Math.max(4, Math.round((point.salesRevenue / maxVal) * 140));
            const hIn = Math.max(4, Math.round((point.cashInflow / maxVal) * 140));
            const hOut = Math.max(4, Math.round((point.cashOutflow / maxVal) * 140));
            return (
              <div
                key={point.date}
                className="flex flex-1 flex-col items-center justify-end gap-1.5"
                title={`${point.date} | Vendas: ${formatMoneyBrl(point.salesRevenue)} | Entradas: ${formatMoneyBrl(point.cashInflow)} | Saídas: ${formatMoneyBrl(point.cashOutflow)}`}
              >
                <div className="flex items-end gap-1" style={{ height: '146px' }}>
                  <div
                    className="w-2.5 rounded-t bg-accent/90 transition-all"
                    style={{ height: `${point.salesRevenue > 0 ? hSales : 2}px` }}
                  />
                  <div
                    className="w-2.5 rounded-t bg-success/85 transition-all"
                    style={{ height: `${point.cashInflow > 0 ? hIn : 2}px` }}
                  />
                  <div
                    className="w-2.5 rounded-t bg-warn/85 transition-all"
                    style={{ height: `${point.cashOutflow > 0 ? hOut : 2}px` }}
                  />
                </div>
                <span className="text-[10px] text-ink-faint">{point.date.slice(5)}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
