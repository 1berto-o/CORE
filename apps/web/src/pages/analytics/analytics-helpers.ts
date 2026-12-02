import { API_BASE } from '../../lib/api';

export type AnalyticsFilterState = {
  from: string;
  to: string;
  comparePrevious: boolean;
  companyId: string;
  branchId: string;
};

export type KpiDescriptor = {
  key: string;
  label: string;
  unit: 'CURRENCY' | 'COUNT' | 'PERCENT' | 'QUANTITY' | 'DAYS' | 'HOURS' | 'SCORE';
  value: number;
  previousValue?: number | null;
  deltaValue?: number | null;
  deltaPercent?: number | null;
  valueType: 'REALIZED' | 'FORECAST' | 'ESTIMATED';
  basis: 'PERIOD_FLOW' | 'SNAPSHOT';
  domain: string;
  sourceOrigin: string;
};

export type ExecutiveResponse = {
  period: {
    from: string;
    to: string;
    compareFrom?: string | null;
    compareTo?: string | null;
  };
  scope: { companyId?: string; branchId?: string };
  allowedDomains: string[];
  freshness: {
    lastSyncedAt: string | null;
    maxLagSeconds: number;
    degradedDomains: string[];
    recentReconciliationMatches: number;
    recentReconciliationVariances: number;
  };
  kpis: KpiDescriptor[];
  timeline: Array<{
    date: string;
    salesRevenue: number;
    cashInflow: number;
    cashOutflow: number;
    purchasing: number;
    fiscal: number;
  }>;
  domainSummaries: Array<{
    domain: string;
    label: string;
    status: string;
    lastSyncedAt: string | null;
    dataLagSeconds: number;
    reconciliationStatus: string | null;
  }>;
  filters: {
    companies: Array<{ id: string; name: string }>;
    branches: Array<{ id: string; companyId: string; name: string; code: string }>;
  };
};

export type DomainAnalyticsResponse = {
  domain: string;
  label: string;
  canDrilldown: boolean;
  period: { from: string; to: string; compareFrom?: string | null; compareTo?: string | null };
  syncState: {
    status: string;
    lastSyncedAt: string | null;
    lastEventAt: string | null;
    dataLagSeconds: number;
    eventsProcessedTotal: number;
    reconciliationStatus: string | null;
  } | null;
  kpis: KpiDescriptor[];
  breakdowns: Array<{
    key: string;
    title: string;
    columns: string[];
    rows: Array<Record<string, string | number>>;
  }>;
};

export type ReportItem = {
  id: string;
  domain: string;
  factType: string;
  sourceEntityType: string;
  sourceEntityId: string;
  sourceNumber?: string | null;
  partnerLabel?: string | null;
  itemLabel?: string | null;
  categoryLabel?: string | null;
  costCenterLabel?: string | null;
  departmentLabel?: string | null;
  status: string;
  valueType: 'REALIZED' | 'FORECAST' | 'ESTIMATED';
  bucketDate: string;
  amountPrimary: number;
  amountSecondary: number;
  quantityPrimary: number;
  quantitySecondary: number;
  canDrilldown: boolean;
};

export type AnalyticalReportResponse = {
  period: { from: string; to: string };
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  items: ReportItem[];
};

export type OperationsResponse = {
  summary: {
    processed: number;
    deduplicated: number;
    late: number;
    failed: number;
    maxLagSeconds: number;
    pendingOutboxEvents: number;
    degradedCount: number;
    lastFailureAt: string | null;
    lastFailureMessage: string | null;
  };
  modelVersions: Array<{
    id: string;
    domain: string;
    modelName: string;
    version: number;
    schemaDigest: string;
    description: string;
    isActive: boolean;
  }>;
  syncStates: Array<{
    id: string;
    domain: string;
    modelVersion: number;
    status: string;
    lastSyncedAt: string | null;
    lastEventAt: string | null;
    lastJobDurationMs: number;
    eventsProcessedTotal: number;
    eventsDeduplicatedTotal: number;
    lateEventsTotal: number;
    failedEventsTotal: number;
    dataLagSeconds: number;
    lastReconciledAt: string | null;
    reconciliationStatus: string | null;
    lastError: string | null;
  }>;
  jobRuns: Array<{
    id: string;
    jobType: string;
    domain: string | null;
    status: string;
    recordsRead: number;
    recordsWritten: number;
    durationMs: number;
    errorMessage: string | null;
    startedAt: string;
    finishedAt: string | null;
  }>;
  reconciliations: Array<{
    id: string;
    domain: string;
    periodKey: string;
    metricKey: string;
    transactionalValue: string;
    analyticalValue: string;
    deltaValue: string;
    status: string;
    checkedAt: string;
  }>;
};

export const ANALYTICS_DOMAIN_OPTIONS = [
  { value: 'COMMERCIAL', label: 'Comercial' },
  { value: 'CRM', label: 'CRM & Pipeline' },
  { value: 'FINANCE', label: 'Financeiro' },
  { value: 'ACCOUNTING', label: 'Contabilidade' },
  { value: 'INVENTORY', label: 'Estoque' },
  { value: 'PURCHASING', label: 'Compras' },
  { value: 'PRODUCTION', label: 'Produção' },
  { value: 'LOGISTICS', label: 'Logística' },
  { value: 'PROJECTS', label: 'Projetos' },
  { value: 'CONTRACTS', label: 'Contratos' },
  { value: 'HR', label: 'Recursos Humanos (Sem PII)' },
  { value: 'FISCAL', label: 'Fiscal & Tributário' },
];

export function defaultAnalyticsFilters(): AnalyticsFilterState {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const fromDate = new Date(now.getTime() - 89 * 86_400_000);
  return {
    from: fromDate.toISOString().slice(0, 10),
    to,
    comparePrevious: true,
    companyId: '',
    branchId: '',
  };
}

export function buildAnalyticsQueryString(params: Record<string, string | number | boolean | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '' && v !== false) {
      sp.set(k, String(v));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export function formatMoneyBrl(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatKpiValue(kpi: Pick<KpiDescriptor, 'unit' | 'value'>): string {
  if (kpi.unit === 'CURRENCY') return formatMoneyBrl(kpi.value);
  if (kpi.unit === 'PERCENT') return `${kpi.value.toFixed(1)}%`;
  if (kpi.unit === 'DAYS') return `${kpi.value.toFixed(1)} d`;
  if (kpi.unit === 'HOURS') return `${kpi.value.toFixed(1)} h`;
  if (kpi.unit === 'SCORE') return `${kpi.value.toFixed(2)} / 5`;
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(kpi.value);
}

export function valueTypeLabel(valueType: string): string {
  if (valueType === 'REALIZED') return 'Realizado';
  if (valueType === 'FORECAST') return 'Previsto';
  return 'Estimado';
}

export function valueTypeBadgeClass(valueType: string): string {
  if (valueType === 'REALIZED') return 'badge-active';
  if (valueType === 'FORECAST') return 'badge-warn';
  return 'badge-neutral';
}

export function formatDateTimeBr(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export async function downloadAnalyticsCsv(params: Record<string, string | number | boolean | undefined>) {
  const qs = buildAnalyticsQueryString(params);
  const res = await fetch(`${API_BASE}/analytics/export${qs}`, {
    method: 'GET',
    credentials: 'include',
  });
  if (!res.ok) {
    const errText = await res.text();
    let message = 'Falha ao exportar CSV analítico.';
    try {
      const parsed = JSON.parse(errText);
      if (typeof parsed?.message === 'string') message = parsed.message;
    } catch {
      // keep fallback
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const disp = res.headers.get('content-disposition') || '';
  const match = disp.match(/filename="([^"]+)"/);
  const filename = match?.[1] || 'core-analytics.csv';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
