import {
  ANALYTICS_DOMAINS,
  AnalyticsDomainCode,
  PERMISSIONS,
  PermissionCode,
} from '@core/contracts';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AnalyticsDomain,
  AnalyticsJobStatus,
  AnalyticsValueType,
  Prisma,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ANALYTICS_DOMAIN_ACCESS,
  isValidAnalyticsDomain,
} from './analytics.constants';
import {
  AnalyticsFilterQueryDto,
  AnalyticsReconcileRequestDto,
  AnalyticsSyncRequestDto,
} from './dto/analytics.dto';
import { AnalyticsProjectionService } from './analytics-projection.service';

export interface PeriodWindow {
  from: Date;
  to: Date;
  fromStr: string;
  toStr: string;
  compareFrom?: Date;
  compareTo?: Date;
  compareFromStr?: string;
  compareToStr?: string;
}

export interface KpiDescriptor {
  key: string;
  label: string;
  unit: 'CURRENCY' | 'COUNT' | 'PERCENT' | 'QUANTITY' | 'DAYS' | 'HOURS' | 'SCORE';
  value: number;
  previousValue?: number | null;
  deltaValue?: number | null;
  deltaPercent?: number | null;
  valueType: 'REALIZED' | 'FORECAST' | 'ESTIMATED';
  basis: 'PERIOD_FLOW' | 'SNAPSHOT';
  domain: AnalyticsDomainCode;
  sourceOrigin: string;
}

function toNumber(v: Prisma.Decimal | number | string | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const n = typeof v === 'number' ? v : Number(v.toString());
  return Number.isFinite(n) ? n : 0;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function toUtcDate(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

function formatUtcDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly projection: AnalyticsProjectionService,
  ) {}

  private hasPermission(user: AuthContext, code: PermissionCode): boolean {
    return user.permissions.includes(code);
  }

  private hasAnyPermission(user: AuthContext, codes: readonly PermissionCode[]): boolean {
    return codes.some((c) => user.permissions.includes(c));
  }

  private assertDomainReadAccess(user: AuthContext, domain: AnalyticsDomainCode) {
    const rule = ANALYTICS_DOMAIN_ACCESS[domain];
    if (!this.hasPermission(user, rule.analyticsPermission)) {
      throw new ForbiddenException(`Permissão analítica ausente para o domínio ${rule.label}.`);
    }
  }

  private assertOriginDomainAccess(user: AuthContext, domain: AnalyticsDomainCode) {
    const rule = ANALYTICS_DOMAIN_ACCESS[domain];
    if (
      !this.hasPermission(user, rule.analyticsPermission) ||
      !this.hasAnyPermission(user, rule.originPermissions)
    ) {
      throw new ForbiddenException(
        `Acesso negado aos registros operacionais de origem do domínio ${rule.label}.`,
      );
    }
  }

  private async resolveScopeFilter(
    organizationId: string,
    companyId?: string,
    branchId?: string,
  ): Promise<{ companyId?: string; branchId?: string }> {
    if (companyId) {
      const company = await this.prisma.company.findFirst({
        where: { id: companyId, organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!company) {
        throw new NotFoundException('Empresa não encontrada na organização.');
      }
    }
    if (branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: {
          id: branchId,
          organizationId,
          deletedAt: null,
          ...(companyId ? { companyId } : {}),
        },
        select: { id: true, companyId: true },
      });
      if (!branch) {
        throw new NotFoundException('Filial não encontrada para o escopo informado.');
      }
      return { companyId: companyId ?? branch.companyId, branchId: branch.id };
    }
    return { companyId, branchId };
  }

  private resolvePeriodWindow(query: AnalyticsFilterQueryDto): PeriodWindow {
    const now = new Date();
    const defaultTo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const defaultFrom = new Date(defaultTo.getTime() - 89 * 86_400_000);

    const from = query.from ? toUtcDate(query.from) : defaultFrom;
    const to = query.to ? toUtcDate(query.to) : defaultTo;

    let compareFrom: Date | undefined;
    let compareTo: Date | undefined;

    if (query.compareFrom && query.compareTo) {
      compareFrom = toUtcDate(query.compareFrom);
      compareTo = toUtcDate(query.compareTo);
    } else if (query.comparePrevious) {
      const spanDays = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1);
      compareTo = new Date(from.getTime() - 86_400_000);
      compareFrom = new Date(compareTo.getTime() - (spanDays - 1) * 86_400_000);
    }

    return {
      from,
      to,
      fromStr: formatUtcDate(from),
      toStr: formatUtcDate(to),
      compareFrom,
      compareTo,
      compareFromStr: compareFrom ? formatUtcDate(compareFrom) : undefined,
      compareToStr: compareTo ? formatUtcDate(compareTo) : undefined,
    };
  }

  private async queryMetricMap(
    organizationId: string,
    opts: {
      domains?: AnalyticsDomain[];
      companyId?: string;
      branchId?: string;
      from?: Date;
      to?: Date;
    },
  ): Promise<Map<string, { value: number; count: number }>> {
    const rows = await this.prisma.analyticsDailyMetric.groupBy({
      by: ['domain', 'metricKey', 'valueType'],
      where: {
        organizationId,
        ...(opts.domains && opts.domains.length > 0 ? { domain: { in: opts.domains } } : {}),
        ...(opts.companyId ? { companyId: opts.companyId } : {}),
        ...(opts.branchId ? { branchId: opts.branchId } : {}),
        ...(opts.from || opts.to
          ? {
              bucketDate: {
                ...(opts.from ? { gte: opts.from } : {}),
                ...(opts.to ? { lte: opts.to } : {}),
              },
            }
          : {}),
      },
      _sum: { numericValue: true, recordCount: true },
    });

    const map = new Map<string, { value: number; count: number }>();
    for (const r of rows) {
      const key = `${r.domain}:${r.metricKey}:${r.valueType}`;
      map.set(key, {
        value: toNumber(r._sum.numericValue),
        count: r._sum.recordCount ?? 0,
      });
    }
    return map;
  }

  private getMetric(
    map: Map<string, { value: number; count: number }>,
    domain: AnalyticsDomainCode,
    metricKey: string,
    valueType: AnalyticsValueType | 'ANY' = 'ANY',
  ): { value: number; count: number } {
    if (valueType !== 'ANY') {
      return map.get(`${domain}:${metricKey}:${valueType}`) ?? { value: 0, count: 0 };
    }
    let value = 0;
    let count = 0;
    for (const vt of ['REALIZED', 'FORECAST', 'ESTIMATED'] as const) {
      const hit = map.get(`${domain}:${metricKey}:${vt}`);
      if (hit) {
        value += hit.value;
        count += hit.count;
      }
    }
    return { value, count };
  }

  private buildKpiWithDelta(
    base: Omit<KpiDescriptor, 'previousValue' | 'deltaValue' | 'deltaPercent'>,
    previousValue?: number | null,
  ): KpiDescriptor {
    if (previousValue === undefined || previousValue === null) {
      return base;
    }
    const deltaValue = round2(base.value - previousValue);
    const deltaPercent =
      Math.abs(previousValue) > 0.0001
        ? round2(((base.value - previousValue) / Math.abs(previousValue)) * 100)
        : base.value !== 0
          ? 100
          : 0;
    return {
      ...base,
      value: round2(base.value),
      previousValue: round2(previousValue),
      deltaValue,
      deltaPercent,
    };
  }

  async getExecutiveDashboard(user: AuthContext, query: AnalyticsFilterQueryDto) {
    const scope = await this.resolveScopeFilter(user.organizationId, query.companyId, query.branchId);
    const window = this.resolvePeriodWindow(query);

    const allowedDomains = ANALYTICS_DOMAINS.filter((d) =>
      this.hasPermission(user, ANALYTICS_DOMAIN_ACCESS[d].analyticsPermission),
    );
    const domainEnums = allowedDomains as AnalyticsDomain[];

    const [
      periodMetrics,
      snapshotMetrics,
      comparePeriodMetrics,
      syncStates,
      companies,
      branches,
      latestReconciliations,
      timelineRows,
    ] = await Promise.all([
      domainEnums.length > 0
        ? this.queryMetricMap(user.organizationId, {
            domains: domainEnums,
            companyId: scope.companyId,
            branchId: scope.branchId,
            from: window.from,
            to: window.to,
          })
        : Promise.resolve(new Map<string, { value: number; count: number }>()),
      domainEnums.length > 0
        ? this.queryMetricMap(user.organizationId, {
            domains: domainEnums,
            companyId: scope.companyId,
            branchId: scope.branchId,
          })
        : Promise.resolve(new Map<string, { value: number; count: number }>()),
      window.compareFrom && window.compareTo && domainEnums.length > 0
        ? this.queryMetricMap(user.organizationId, {
            domains: domainEnums,
            companyId: scope.companyId,
            branchId: scope.branchId,
            from: window.compareFrom,
            to: window.compareTo,
          })
        : Promise.resolve(null),
      this.prisma.analyticsSyncState.findMany({
        where: { organizationId: user.organizationId },
        orderBy: { domain: 'asc' },
      }),
      this.prisma.company.findMany({
        where: { organizationId: user.organizationId, deletedAt: null },
        select: { id: true, legalName: true, tradeName: true },
        orderBy: { legalName: 'asc' },
      }),
      this.prisma.branch.findMany({
        where: { organizationId: user.organizationId, deletedAt: null },
        select: { id: true, companyId: true, name: true, code: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.analyticsReconciliationLog.findMany({
        where: { organizationId: user.organizationId },
        orderBy: { checkedAt: 'desc' },
        take: 12,
      }),
      domainEnums.length > 0
        ? this.prisma.analyticsDailyMetric.groupBy({
            by: ['bucketDate', 'domain', 'metricKey'],
            where: {
              organizationId: user.organizationId,
              domain: { in: domainEnums },
              metricKey: {
                in: [
                  'sales_revenue',
                  'cash_inflow',
                  'cash_outflow',
                  'purchasing_realized_amount',
                  'fiscal_documents_total',
                ],
              },
              bucketDate: { gte: window.from, lte: window.to },
              ...(scope.companyId ? { companyId: scope.companyId } : {}),
              ...(scope.branchId ? { branchId: scope.branchId } : {}),
            },
            _sum: { numericValue: true },
            orderBy: { bucketDate: 'asc' },
          })
        : Promise.resolve([]),
    ]);

    const kpis: KpiDescriptor[] = [];

    if (allowedDomains.includes('COMMERCIAL')) {
      const rev = this.getMetric(periodMetrics, 'COMMERCIAL', 'sales_revenue', AnalyticsValueType.REALIZED);
      const prevRev = comparePeriodMetrics
        ? this.getMetric(comparePeriodMetrics, 'COMMERCIAL', 'sales_revenue', AnalyticsValueType.REALIZED).value
        : null;
      const ordersCount = this.getMetric(periodMetrics, 'COMMERCIAL', 'sales_orders_count', AnalyticsValueType.REALIZED).value;
      const prevOrdersCount = comparePeriodMetrics
        ? this.getMetric(comparePeriodMetrics, 'COMMERCIAL', 'sales_orders_count', AnalyticsValueType.REALIZED).value
        : null;
      const avgTicket = ordersCount > 0 ? rev.value / ordersCount : 0;
      const prevTicket =
        prevOrdersCount !== null && prevOrdersCount > 0 && prevRev !== null
          ? prevRev / prevOrdersCount
          : prevRev !== null
            ? 0
            : null;

      kpis.push(
        this.buildKpiWithDelta(
          {
            key: 'sales_revenue',
            label: 'Faturamento Realizado',
            unit: 'CURRENCY',
            value: round2(rev.value),
            valueType: 'REALIZED',
            basis: 'PERIOD_FLOW',
            domain: 'COMMERCIAL',
            sourceOrigin: 'sales_orders (CONFIRMED/COMPLETED)',
          },
          prevRev,
        ),
        this.buildKpiWithDelta(
          {
            key: 'sales_avg_ticket',
            label: 'Ticket Médio de Vendas',
            unit: 'CURRENCY',
            value: round2(avgTicket),
            valueType: 'REALIZED',
            basis: 'PERIOD_FLOW',
            domain: 'COMMERCIAL',
            sourceOrigin: 'sales_orders (faturamento / pedidos)',
          },
          prevTicket,
        ),
      );
    }

    if (allowedDomains.includes('CRM')) {
      const weighted = this.getMetric(snapshotMetrics, 'CRM', 'crm_weighted_pipeline', AnalyticsValueType.ESTIMATED).value;
      kpis.push({
        key: 'crm_weighted_pipeline',
        label: 'Pipeline Ponderado CRM',
        unit: 'CURRENCY',
        value: round2(weighted),
        valueType: 'ESTIMATED',
        basis: 'SNAPSHOT',
        domain: 'CRM',
        sourceOrigin: 'crm_opportunities (amount * probability)',
      });
    }

    if (allowedDomains.includes('FINANCE')) {
      const cashIn = this.getMetric(periodMetrics, 'FINANCE', 'cash_inflow', AnalyticsValueType.REALIZED).value;
      const cashOut = this.getMetric(periodMetrics, 'FINANCE', 'cash_outflow', AnalyticsValueType.REALIZED).value;
      const prevIn = comparePeriodMetrics
        ? this.getMetric(comparePeriodMetrics, 'FINANCE', 'cash_inflow', AnalyticsValueType.REALIZED).value
        : null;
      const prevOut = comparePeriodMetrics
        ? this.getMetric(comparePeriodMetrics, 'FINANCE', 'cash_outflow', AnalyticsValueType.REALIZED).value
        : null;
      const net = cashIn - cashOut;
      const prevNet = prevIn !== null && prevOut !== null ? prevIn - prevOut : null;
      const arOpen = this.getMetric(snapshotMetrics, 'FINANCE', 'receivables_open', AnalyticsValueType.FORECAST).value;
      const apOpen = this.getMetric(snapshotMetrics, 'FINANCE', 'payables_open', AnalyticsValueType.FORECAST).value;
      const arOverdue = this.getMetric(snapshotMetrics, 'FINANCE', 'receivables_overdue', AnalyticsValueType.REALIZED).value;

      kpis.push(
        this.buildKpiWithDelta(
          {
            key: 'cash_net_flow',
            label: 'Fluxo de Caixa Líquido',
            unit: 'CURRENCY',
            value: round2(net),
            valueType: 'REALIZED',
            basis: 'PERIOD_FLOW',
            domain: 'FINANCE',
            sourceOrigin: 'finance_movements (IN - OUT)',
          },
          prevNet,
        ),
        {
          key: 'receivables_open',
          label: 'Contas a Receber em Aberto',
          unit: 'CURRENCY',
          value: round2(arOpen),
          valueType: 'FORECAST',
          basis: 'SNAPSHOT',
          domain: 'FINANCE',
          sourceOrigin: 'receivables (open_amount)',
        },
        {
          key: 'payables_open',
          label: 'Contas a Pagar em Aberto',
          unit: 'CURRENCY',
          value: round2(apOpen),
          valueType: 'FORECAST',
          basis: 'SNAPSHOT',
          domain: 'FINANCE',
          sourceOrigin: 'payables (open_amount)',
        },
        {
          key: 'receivables_overdue',
          label: 'Inadimplência (Receber Vencido)',
          unit: 'CURRENCY',
          value: round2(arOverdue),
          valueType: 'REALIZED',
          basis: 'SNAPSHOT',
          domain: 'FINANCE',
          sourceOrigin: 'receivables (due_date < hoje)',
        },
      );
    }

    if (allowedDomains.includes('INVENTORY')) {
      const stockVal = this.getMetric(snapshotMetrics, 'INVENTORY', 'inventory_stock_value', AnalyticsValueType.REALIZED).value;
      const ruptures = this.getMetric(snapshotMetrics, 'INVENTORY', 'inventory_rupture_count', AnalyticsValueType.REALIZED).value;
      kpis.push(
        {
          key: 'inventory_stock_value',
          label: 'Valor em Estoque',
          unit: 'CURRENCY',
          value: round2(stockVal),
          valueType: 'REALIZED',
          basis: 'SNAPSHOT',
          domain: 'INVENTORY',
          sourceOrigin: 'stock_balances (on_hand * avg_unit_cost)',
        },
        {
          key: 'inventory_rupture_count',
          label: 'Itens em Ruptura / Mínimo',
          unit: 'COUNT',
          value: round2(ruptures),
          valueType: 'REALIZED',
          basis: 'SNAPSHOT',
          domain: 'INVENTORY',
          sourceOrigin: 'stock_balances vs min_stock_qty',
        },
      );
    }

    if (allowedDomains.includes('PRODUCTION')) {
      const planned = this.getMetric(periodMetrics, 'PRODUCTION', 'production_qty_planned', AnalyticsValueType.FORECAST).value;
      const produced = this.getMetric(periodMetrics, 'PRODUCTION', 'production_qty_produced', AnalyticsValueType.REALIZED).value;
      const eff = planned > 0 ? (produced / planned) * 100 : 0;
      kpis.push({
        key: 'production_efficiency',
        label: 'Eficiência Produtiva',
        unit: 'PERCENT',
        value: round2(eff),
        valueType: 'REALIZED',
        basis: 'PERIOD_FLOW',
        domain: 'PRODUCTION',
        sourceOrigin: 'production_orders (produzido / planejado)',
      });
    }

    if (allowedDomains.includes('LOGISTICS')) {
      const deliveries = this.getMetric(periodMetrics, 'LOGISTICS', 'logistics_deliveries_completed', AnalyticsValueType.REALIZED).value;
      const onTime = this.getMetric(periodMetrics, 'LOGISTICS', 'logistics_on_time_count', AnalyticsValueType.REALIZED).value;
      const sla = deliveries > 0 ? (onTime / deliveries) * 100 : 0;
      kpis.push({
        key: 'logistics_sla_percent',
        label: 'Entregas no Prazo (OTD)',
        unit: 'PERCENT',
        value: round2(sla),
        valueType: 'REALIZED',
        basis: 'PERIOD_FLOW',
        domain: 'LOGISTICS',
        sourceOrigin: 'logistics_loads (actual <= planned)',
      });
    }

    if (allowedDomains.includes('HR')) {
      const headcount = this.getMetric(snapshotMetrics, 'HR', 'hr_active_headcount', AnalyticsValueType.REALIZED).value;
      kpis.push({
        key: 'hr_active_headcount',
        label: 'Quadro Ativo (Sem PII)',
        unit: 'COUNT',
        value: round2(headcount),
        valueType: 'REALIZED',
        basis: 'SNAPSHOT',
        domain: 'HR',
        sourceOrigin: 'hr_employees (ACTIVE/ON_LEAVE)',
      });
    }

    if (allowedDomains.includes('FISCAL')) {
      const netTax = this.getMetric(periodMetrics, 'FISCAL', 'fiscal_net_payable', AnalyticsValueType.REALIZED).value;
      const divs = this.getMetric(snapshotMetrics, 'FISCAL', 'fiscal_open_divergences', AnalyticsValueType.REALIZED).value;
      kpis.push(
        {
          key: 'fiscal_net_payable',
          label: 'Imposto Líquido Apurado',
          unit: 'CURRENCY',
          value: round2(netTax),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain: 'FISCAL',
          sourceOrigin: 'fiscal_apurations',
        },
        {
          key: 'fiscal_open_divergences',
          label: 'Divergências Fiscais Abertas',
          unit: 'COUNT',
          value: round2(divs),
          valueType: 'REALIZED',
          basis: 'SNAPSHOT',
          domain: 'FISCAL',
          sourceOrigin: 'fiscal_divergences (OPEN)',
        },
      );
    }

    const timelineMap = new Map<
      string,
      { date: string; salesRevenue: number; cashInflow: number; cashOutflow: number; purchasing: number; fiscal: number }
    >();
    for (const row of timelineRows) {
      const date = formatUtcDate(row.bucketDate);
      const entry = timelineMap.get(date) ?? {
        date,
        salesRevenue: 0,
        cashInflow: 0,
        cashOutflow: 0,
        purchasing: 0,
        fiscal: 0,
      };
      const val = toNumber(row._sum.numericValue);
      if (row.metricKey === 'sales_revenue') entry.salesRevenue += val;
      if (row.metricKey === 'cash_inflow') entry.cashInflow += val;
      if (row.metricKey === 'cash_outflow') entry.cashOutflow += val;
      if (row.metricKey === 'purchasing_realized_amount') entry.purchasing += val;
      if (row.metricKey === 'fiscal_documents_total') entry.fiscal += val;
      timelineMap.set(date, entry);
    }

    const domainSummaries = allowedDomains.map((domain) => {
      const state = syncStates.find((s) => s.domain === domain);
      return {
        domain,
        label: ANALYTICS_DOMAIN_ACCESS[domain].label,
        status: state?.status ?? 'HEALTHY',
        lastSyncedAt: state?.lastSyncedAt ?? null,
        dataLagSeconds: state?.dataLagSeconds ?? 0,
        reconciliationStatus: state?.reconciliationStatus ?? null,
      };
    });

    const latestSync = syncStates.reduce<Date | null>(
      (acc, s) => (!s.lastSyncedAt ? acc : !acc || s.lastSyncedAt > acc ? s.lastSyncedAt : acc),
      null,
    );
    const maxLagSeconds = syncStates.reduce((acc, s) => Math.max(acc, s.dataLagSeconds), 0);

    return {
      period: {
        from: window.fromStr,
        to: window.toStr,
        compareFrom: window.compareFromStr ?? null,
        compareTo: window.compareToStr ?? null,
      },
      scope,
      allowedDomains,
      freshness: {
        lastSyncedAt: latestSync,
        maxLagSeconds,
        degradedDomains: syncStates.filter((s) => s.status === 'DEGRADED').map((s) => s.domain),
        recentReconciliationMatches: latestReconciliations.filter((r) => r.status !== 'VARIANCE_DETECTED').length,
        recentReconciliationVariances: latestReconciliations.filter((r) => r.status === 'VARIANCE_DETECTED').length,
      },
      kpis,
      timeline: Array.from(timelineMap.values()).map((t) => ({
        ...t,
        salesRevenue: round2(t.salesRevenue),
        cashInflow: round2(t.cashInflow),
        cashOutflow: round2(t.cashOutflow),
        purchasing: round2(t.purchasing),
        fiscal: round2(t.fiscal),
      })),
      domainSummaries,
      filters: {
        companies: companies.map((c) => ({ id: c.id, name: c.tradeName || c.legalName })),
        branches,
      },
    };
  }

  async getDomainAnalytics(user: AuthContext, domainParam: string, query: AnalyticsFilterQueryDto) {
    if (!isValidAnalyticsDomain(domainParam)) {
      throw new NotFoundException(`Domínio analítico desconhecido: ${domainParam}`);
    }
    const domain = domainParam as AnalyticsDomainCode;
    this.assertDomainReadAccess(user, domain);

    const scope = await this.resolveScopeFilter(user.organizationId, query.companyId, query.branchId);
    const window = this.resolvePeriodWindow(query);
    const domainEnum = domain as AnalyticsDomain;

    const canDrilldown = this.hasAnyPermission(user, ANALYTICS_DOMAIN_ACCESS[domain].originPermissions);
    const canSeeCompetencies =
      domain !== 'HR' ||
      this.hasAnyPermission(user, [PERMISSIONS.HR_COMPETENCIES_READ, PERMISSIONS.HR_REPORTS_READ]);

    const flowScopedDomains = new Set<AnalyticsDomainCode>(['COMMERCIAL', 'LOGISTICS', 'FISCAL']);
    const [periodMetrics, snapshotMetrics, compareMetrics, facts, syncState] = await Promise.all([
      this.queryMetricMap(user.organizationId, {
        domains: [domainEnum],
        companyId: scope.companyId,
        branchId: scope.branchId,
        from: window.from,
        to: window.to,
      }),
      this.queryMetricMap(user.organizationId, {
        domains: [domainEnum],
        companyId: scope.companyId,
        branchId: scope.branchId,
      }),
      window.compareFrom && window.compareTo
        ? this.queryMetricMap(user.organizationId, {
            domains: [domainEnum],
            companyId: scope.companyId,
            branchId: scope.branchId,
            from: window.compareFrom,
            to: window.compareTo,
          })
        : Promise.resolve(null),
      this.prisma.analyticsDomainFact.findMany({
        where: {
          organizationId: user.organizationId,
          domain: domainEnum,
          ...(flowScopedDomains.has(domain) ? { bucketDate: { gte: window.from, lte: window.to } } : {}),
          ...(scope.companyId ? { companyId: scope.companyId } : {}),
          ...(scope.branchId ? { branchId: scope.branchId } : {}),
        },
        orderBy: [{ bucketDate: 'desc' }, { amountPrimary: 'desc' }],
        take: 5000,
      }),
      this.prisma.analyticsSyncState.findUnique({
        where: { organizationId_domain: { organizationId: user.organizationId, domain: domainEnum } },
      }),
    ]);

    const periodFacts = facts.filter((f) => f.bucketDate >= window.from && f.bucketDate <= window.to);
    const kpis: KpiDescriptor[] = [];
    const breakdowns: Array<{
      key: string;
      title: string;
      columns: string[];
      rows: Array<Record<string, string | number>>;
    }> = [];

    if (domain === 'COMMERCIAL') {
      const rev = this.getMetric(periodMetrics, 'COMMERCIAL', 'sales_revenue', AnalyticsValueType.REALIZED).value;
      const prevRev = compareMetrics
        ? this.getMetric(compareMetrics, 'COMMERCIAL', 'sales_revenue', AnalyticsValueType.REALIZED).value
        : null;
      const disc = this.getMetric(periodMetrics, 'COMMERCIAL', 'sales_discount', AnalyticsValueType.REALIZED).value;
      const count = this.getMetric(periodMetrics, 'COMMERCIAL', 'sales_orders_count', AnalyticsValueType.REALIZED).value;
      const pipe = this.getMetric(periodMetrics, 'COMMERCIAL', 'sales_pipeline_amount', AnalyticsValueType.FORECAST).value;
      const qConv = this.getMetric(periodMetrics, 'COMMERCIAL', 'quotations_converted_count', AnalyticsValueType.REALIZED).value;
      const qOpen = this.getMetric(periodMetrics, 'COMMERCIAL', 'quotations_open_count', AnalyticsValueType.FORECAST).value;
      const qConvRate = qConv + qOpen > 0 ? (qConv / (qConv + qOpen)) * 100 : 0;

      kpis.push(
        this.buildKpiWithDelta(
          {
            key: 'sales_revenue',
            label: 'Vendas Realizadas',
            unit: 'CURRENCY',
            value: round2(rev),
            valueType: 'REALIZED',
            basis: 'PERIOD_FLOW',
            domain,
            sourceOrigin: 'sales_orders',
          },
          prevRev,
        ),
        {
          key: 'sales_orders_count',
          label: 'Pedidos Confirmados',
          unit: 'COUNT',
          value: count,
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'sales_orders',
        },
        {
          key: 'sales_avg_ticket',
          label: 'Ticket Médio',
          unit: 'CURRENCY',
          value: round2(count > 0 ? rev / count : 0),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'sales_orders',
        },
        {
          key: 'sales_discount',
          label: 'Descontos Concedidos',
          unit: 'CURRENCY',
          value: round2(disc),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'sales_orders',
        },
        {
          key: 'sales_pipeline_amount',
          label: 'Pedidos em Aberto (Previsto)',
          unit: 'CURRENCY',
          value: round2(pipe),
          valueType: 'FORECAST',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'sales_orders (DRAFT/PENDING)',
        },
        {
          key: 'quotation_conversion_rate',
          label: 'Conversão de Orçamentos',
          unit: 'PERCENT',
          value: round2(qConvRate),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'quotations',
        },
      );

      const byPartner = new Map<string, { label: string; total: number; orders: number }>();
      const byItem = new Map<string, { label: string; total: number; qty: number }>();
      for (const f of periodFacts) {
        if (f.factType === 'SALES_ORDER' && f.valueType === AnalyticsValueType.REALIZED) {
          const label = f.partnerLabel || 'Cliente não informado';
          const cur = byPartner.get(label) ?? { label, total: 0, orders: 0 };
          cur.total += toNumber(f.amountPrimary);
          cur.orders += 1;
          byPartner.set(label, cur);
        }
        if (f.factType === 'SALES_ITEM_VOLUME') {
          const label = f.itemLabel || 'Item';
          const cur = byItem.get(label) ?? { label, total: 0, qty: 0 };
          cur.total += toNumber(f.amountPrimary);
          cur.qty += toNumber(f.quantityPrimary);
          byItem.set(label, cur);
        }
      }
      breakdowns.push(
        {
          key: 'top_customers',
          title: 'Maiores Clientes no Período',
          columns: ['Cliente', 'Pedidos', 'Volume (R$)'],
          rows: Array.from(byPartner.values())
            .sort((a, b) => b.total - a.total)
            .slice(0, 10)
            .map((r) => ({ label: r.label, count: r.orders, value: round2(r.total) })),
        },
        {
          key: 'top_products',
          title: 'Produtos com Maior Volume',
          columns: ['Produto', 'Qtd', 'Receita (R$)'],
          rows: Array.from(byItem.values())
            .sort((a, b) => b.total - a.total)
            .slice(0, 10)
            .map((r) => ({ label: r.label, qty: round2(r.qty), value: round2(r.total) })),
        },
      );
    } else if (domain === 'CRM') {
      const leadsTotal = this.getMetric(periodMetrics, 'CRM', 'crm_leads_total', AnalyticsValueType.REALIZED).value;
      const leadsConv = this.getMetric(periodMetrics, 'CRM', 'crm_leads_converted', AnalyticsValueType.REALIZED).value;
      const pipe = this.getMetric(snapshotMetrics, 'CRM', 'crm_pipeline_amount', AnalyticsValueType.FORECAST).value;
      const weighted = this.getMetric(snapshotMetrics, 'CRM', 'crm_weighted_pipeline', AnalyticsValueType.ESTIMATED).value;
      const wonAmt = this.getMetric(periodMetrics, 'CRM', 'crm_won_amount', AnalyticsValueType.REALIZED).value;
      const wonCnt = this.getMetric(periodMetrics, 'CRM', 'crm_won_count', AnalyticsValueType.REALIZED).value;
      const lostCnt = this.getMetric(periodMetrics, 'CRM', 'crm_lost_count', AnalyticsValueType.REALIZED).value;

      kpis.push(
        {
          key: 'crm_pipeline_amount',
          label: 'Pipeline Aberto (Previsto)',
          unit: 'CURRENCY',
          value: round2(pipe),
          valueType: 'FORECAST',
          basis: 'SNAPSHOT',
          domain,
          sourceOrigin: 'crm_opportunities (OPEN)',
        },
        {
          key: 'crm_weighted_pipeline',
          label: 'Pipeline Ponderado (Estimado)',
          unit: 'CURRENCY',
          value: round2(weighted),
          valueType: 'ESTIMATED',
          basis: 'SNAPSHOT',
          domain,
          sourceOrigin: 'crm_opportunities',
        },
        {
          key: 'crm_won_amount',
          label: 'Oportunidades Ganhas',
          unit: 'CURRENCY',
          value: round2(wonAmt),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'crm_opportunities (WON)',
        },
        {
          key: 'crm_win_rate',
          label: 'Taxa de Conversão do Funil',
          unit: 'PERCENT',
          value: round2(wonCnt + lostCnt > 0 ? (wonCnt / (wonCnt + lostCnt)) * 100 : 0),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'crm_opportunities',
        },
        {
          key: 'crm_lead_conversion',
          label: 'Conversão de Leads',
          unit: 'PERCENT',
          value: round2(leadsTotal > 0 ? (leadsConv / leadsTotal) * 100 : 0),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'crm_leads',
        },
      );

      const byStage = new Map<string, { label: string; count: number; total: number }>();
      for (const f of facts.filter((x) => x.factType === 'CRM_OPPORTUNITY')) {
        const attrs = (f.attributesJson ?? {}) as Record<string, unknown>;
        const stage = String(attrs.stageName || f.status);
        const cur = byStage.get(stage) ?? { label: stage, count: 0, total: 0 };
        cur.count += 1;
        cur.total += toNumber(f.amountPrimary);
        byStage.set(stage, cur);
      }
      breakdowns.push({
        key: 'pipeline_stages',
        title: 'Desempenho por Estágio do Pipeline',
        columns: ['Estágio', 'Oportunidades', 'Valor (R$)'],
        rows: Array.from(byStage.values()).map((r) => ({ label: r.label, count: r.count, value: round2(r.total) })),
      });
    } else if (domain === 'FINANCE' || domain === 'ACCOUNTING') {
      const finSnap =
        domain === 'FINANCE'
          ? snapshotMetrics
          : await this.queryMetricMap(user.organizationId, {
              domains: [AnalyticsDomain.FINANCE],
              companyId: scope.companyId,
              branchId: scope.branchId,
            });
      const finPeriod =
        domain === 'FINANCE'
          ? periodMetrics
          : await this.queryMetricMap(user.organizationId, {
              domains: [AnalyticsDomain.FINANCE],
              companyId: scope.companyId,
              branchId: scope.branchId,
              from: window.from,
              to: window.to,
            });
      const accPeriod =
        domain === 'ACCOUNTING'
          ? periodMetrics
          : await this.queryMetricMap(user.organizationId, {
              domains: [AnalyticsDomain.ACCOUNTING],
              companyId: scope.companyId,
              branchId: scope.branchId,
              from: window.from,
              to: window.to,
            });

      const arOpen = this.getMetric(finSnap, 'FINANCE', 'receivables_open', AnalyticsValueType.FORECAST).value;
      const apOpen = this.getMetric(finSnap, 'FINANCE', 'payables_open', AnalyticsValueType.FORECAST).value;
      const arOver = this.getMetric(finSnap, 'FINANCE', 'receivables_overdue', AnalyticsValueType.REALIZED).value;
      const cashIn = this.getMetric(finPeriod, 'FINANCE', 'cash_inflow', AnalyticsValueType.REALIZED).value;
      const cashOut = this.getMetric(finPeriod, 'FINANCE', 'cash_outflow', AnalyticsValueType.REALIZED).value;
      const accRev = this.getMetric(accPeriod, 'ACCOUNTING', 'accounting_revenue', AnalyticsValueType.REALIZED).value;
      const accExp =
        this.getMetric(accPeriod, 'ACCOUNTING', 'accounting_expense', AnalyticsValueType.REALIZED).value +
        this.getMetric(accPeriod, 'ACCOUNTING', 'accounting_cost', AnalyticsValueType.REALIZED).value;

      kpis.push(
        {
          key: 'receivables_open',
          label: 'Contas a Receber Aberto',
          unit: 'CURRENCY',
          value: round2(arOpen),
          valueType: 'FORECAST',
          basis: 'SNAPSHOT',
          domain: 'FINANCE',
          sourceOrigin: 'receivables',
        },
        {
          key: 'payables_open',
          label: 'Contas a Pagar Aberto',
          unit: 'CURRENCY',
          value: round2(apOpen),
          valueType: 'FORECAST',
          basis: 'SNAPSHOT',
          domain: 'FINANCE',
          sourceOrigin: 'payables',
        },
        {
          key: 'receivables_overdue',
          label: 'Inadimplência a Receber',
          unit: 'CURRENCY',
          value: round2(arOver),
          valueType: 'REALIZED',
          basis: 'SNAPSHOT',
          domain: 'FINANCE',
          sourceOrigin: 'receivables',
        },
        {
          key: 'cash_net_flow',
          label: 'Fluxo de Caixa Realizado',
          unit: 'CURRENCY',
          value: round2(cashIn - cashOut),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain: 'FINANCE',
          sourceOrigin: 'finance_movements',
        },
        {
          key: 'accounting_revenue',
          label: 'Receita Contábil (POSTED)',
          unit: 'CURRENCY',
          value: round2(accRev),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain: 'ACCOUNTING',
          sourceOrigin: 'accounting_entries',
        },
        {
          key: 'accounting_expense',
          label: 'Custos e Despesas Contábeis',
          unit: 'CURRENCY',
          value: round2(accExp),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain: 'ACCOUNTING',
          sourceOrigin: 'accounting_entries',
        },
      );

      const agingMap = new Map<string, { label: string; receivables: number; payables: number }>();
      const costCenterMap = new Map<string, { label: string; amount: number; count: number }>();
      const categoryMap = new Map<string, { label: string; receivable: number; payable: number }>();
      const finFacts =
        domain === 'FINANCE'
          ? facts
          : await this.prisma.analyticsDomainFact.findMany({
              where: {
                organizationId: user.organizationId,
                domain: AnalyticsDomain.FINANCE,
                ...(scope.companyId ? { companyId: scope.companyId } : {}),
                ...(scope.branchId ? { branchId: scope.branchId } : {}),
              },
              take: 1000,
            });

      for (const f of finFacts) {
        if (f.factType === 'RECEIVABLE' || f.factType === 'PAYABLE') {
          const openAmt = toNumber(f.amountSecondary);
          const origAmt = toNumber(f.amountPrimary);
          const attrs = (f.attributesJson ?? {}) as Record<string, unknown>;
          const bucket = String(attrs.agingBucket || 'A_VENCER');
          if (openAmt > 0 && f.status !== 'CANCELLED') {
            const ag = agingMap.get(bucket) ?? { label: bucket, receivables: 0, payables: 0 };
            if (f.factType === 'RECEIVABLE') ag.receivables += openAmt;
            else ag.payables += openAmt;
            agingMap.set(bucket, ag);
          }
          if (f.bucketDate >= window.from && f.bucketDate <= window.to && f.status !== 'CANCELLED') {
            const cat = f.categoryLabel || 'Sem categoria';
            const catEntry = categoryMap.get(cat) ?? { label: cat, receivable: 0, payable: 0 };
            if (f.factType === 'RECEIVABLE') catEntry.receivable += origAmt;
            else catEntry.payable += origAmt;
            categoryMap.set(cat, catEntry);

            if (f.factType === 'PAYABLE') {
              const cc = f.costCenterLabel || 'Sem centro de custo';
              const ccEntry = costCenterMap.get(cc) ?? { label: cc, amount: 0, count: 0 };
              ccEntry.amount += origAmt;
              ccEntry.count += 1;
              costCenterMap.set(cc, ccEntry);
            }
          }
        }
      }

      breakdowns.push(
        {
          key: 'aging',
          title: 'Aging de Títulos em Aberto',
          columns: ['Faixa', 'A Receber (R$)', 'A Pagar (R$)'],
          rows: Array.from(agingMap.values()).map((r) => ({
            label: r.label,
            receivables: round2(r.receivables),
            payables: round2(r.payables),
          })),
        },
        {
          key: 'categories',
          title: 'Receitas e Despesas por Categoria',
          columns: ['Categoria', 'Receitas (R$)', 'Despesas (R$)'],
          rows: Array.from(categoryMap.values()).map((r) => ({
            label: r.label,
            receivable: round2(r.receivable),
            payable: round2(r.payable),
          })),
        },
        {
          key: 'cost_centers',
          title: 'Despesas por Centro de Custo',
          columns: ['Centro de Custo', 'Títulos', 'Total (R$)'],
          rows: Array.from(costCenterMap.values()).map((r) => ({
            label: r.label,
            count: r.count,
            value: round2(r.amount),
          })),
        },
      );
    } else if (domain === 'INVENTORY' || domain === 'PURCHASING') {
      const invSnap =
        domain === 'INVENTORY'
          ? snapshotMetrics
          : await this.queryMetricMap(user.organizationId, {
              domains: [AnalyticsDomain.INVENTORY],
              companyId: scope.companyId,
              branchId: scope.branchId,
            });
      const invPeriod =
        domain === 'INVENTORY'
          ? periodMetrics
          : await this.queryMetricMap(user.organizationId, {
              domains: [AnalyticsDomain.INVENTORY],
              companyId: scope.companyId,
              branchId: scope.branchId,
              from: window.from,
              to: window.to,
            });
      const purPeriod =
        domain === 'PURCHASING'
          ? periodMetrics
          : await this.queryMetricMap(user.organizationId, {
              domains: [AnalyticsDomain.PURCHASING],
              companyId: scope.companyId,
              branchId: scope.branchId,
              from: window.from,
              to: window.to,
            });

      const stockVal = this.getMetric(invSnap, 'INVENTORY', 'inventory_stock_value', AnalyticsValueType.REALIZED).value;
      const onHand = this.getMetric(invSnap, 'INVENTORY', 'inventory_on_hand_qty', AnalyticsValueType.REALIZED).value;
      const reserved = this.getMetric(invSnap, 'INVENTORY', 'inventory_reserved_qty', AnalyticsValueType.REALIZED).value;
      const blocked = this.getMetric(invSnap, 'INVENTORY', 'inventory_blocked_qty', AnalyticsValueType.REALIZED).value;
      const ruptures = this.getMetric(invSnap, 'INVENTORY', 'inventory_rupture_count', AnalyticsValueType.REALIZED).value;
      const outbound = this.getMetric(invPeriod, 'INVENTORY', 'inventory_outbound_qty', AnalyticsValueType.REALIZED).value;
      const periodDays = Math.max(1, Math.round((window.to.getTime() - window.from.getTime()) / 86_400_000) + 1);
      const turnover = onHand > 0 ? outbound / onHand : 0;
      const coverageDays = outbound > 0 ? (onHand / (outbound / periodDays)) : 0;
      const purRealized = this.getMetric(purPeriod, 'PURCHASING', 'purchasing_realized_amount', AnalyticsValueType.REALIZED).value;
      const purOpen = this.getMetric(purPeriod, 'PURCHASING', 'purchasing_open_amount', AnalyticsValueType.FORECAST).value;

      kpis.push(
        {
          key: 'inventory_stock_value',
          label: 'Valor Total em Estoque',
          unit: 'CURRENCY',
          value: round2(stockVal),
          valueType: 'REALIZED',
          basis: 'SNAPSHOT',
          domain: 'INVENTORY',
          sourceOrigin: 'stock_balances',
        },
        {
          key: 'inventory_turnover',
          label: 'Giro de Estoque (Estimado)',
          unit: 'QUANTITY',
          value: round2(turnover),
          valueType: 'ESTIMATED',
          basis: 'PERIOD_FLOW',
          domain: 'INVENTORY',
          sourceOrigin: 'stock_movements / stock_balances',
        },
        {
          key: 'inventory_coverage_days',
          label: 'Cobertura Média (Dias)',
          unit: 'DAYS',
          value: round2(coverageDays),
          valueType: 'ESTIMATED',
          basis: 'PERIOD_FLOW',
          domain: 'INVENTORY',
          sourceOrigin: 'stock_balances / consumo médio diário',
        },
        {
          key: 'inventory_rupture_count',
          label: 'Rupturas / Abaixo Mínimo',
          unit: 'COUNT',
          value: ruptures,
          valueType: 'REALIZED',
          basis: 'SNAPSHOT',
          domain: 'INVENTORY',
          sourceOrigin: 'stock_balances',
        },
        {
          key: 'inventory_reserved_blocked',
          label: 'Qtd Reservada / Bloqueada',
          unit: 'QUANTITY',
          value: round2(reserved + blocked),
          valueType: 'REALIZED',
          basis: 'SNAPSHOT',
          domain: 'INVENTORY',
          sourceOrigin: 'stock_balances (reserved + blocked)',
        },
        {
          key: 'purchasing_realized_amount',
          label: 'Compras Recebidas (Realizado)',
          unit: 'CURRENCY',
          value: round2(purRealized),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain: 'PURCHASING',
          sourceOrigin: 'purchase_orders (RECEIVED)',
        },
        {
          key: 'purchasing_open_amount',
          label: 'Compras em Aberto (Previsto)',
          unit: 'CURRENCY',
          value: round2(purOpen),
          valueType: 'FORECAST',
          basis: 'PERIOD_FLOW',
          domain: 'PURCHASING',
          sourceOrigin: 'purchase_orders (OPEN)',
        },
      );

      const supMap = new Map<string, { label: string; received: number; rejected: number; orders: number }>();
      const purFacts =
        domain === 'PURCHASING'
          ? facts
          : await this.prisma.analyticsDomainFact.findMany({
              where: {
                organizationId: user.organizationId,
                domain: AnalyticsDomain.PURCHASING,
                ...(scope.companyId ? { companyId: scope.companyId } : {}),
                ...(scope.branchId ? { branchId: scope.branchId } : {}),
              },
              take: 500,
            });
      for (const f of purFacts) {
        const label = f.partnerLabel || 'Fornecedor';
        const cur = supMap.get(label) ?? { label, received: 0, rejected: 0, orders: 0 };
        if (f.factType === 'PURCHASE_ORDER') cur.orders += 1;
        if (f.factType === 'GOODS_RECEIPT') {
          cur.received += toNumber(f.quantityPrimary);
          cur.rejected += toNumber(f.quantitySecondary);
        }
        supMap.set(label, cur);
      }

      breakdowns.push({
        key: 'suppliers_performance',
        title: 'Desempenho de Fornecedores',
        columns: ['Fornecedor', 'Pedidos', 'Qtd Recebida', 'Qtd Rejeitada'],
        rows: Array.from(supMap.values()).map((r) => ({
          label: r.label,
          orders: r.orders,
          received: round2(r.received),
          rejected: round2(r.rejected),
        })),
      });
    } else if (domain === 'PRODUCTION') {
      const planned = this.getMetric(periodMetrics, 'PRODUCTION', 'production_qty_planned', AnalyticsValueType.FORECAST).value;
      const produced = this.getMetric(periodMetrics, 'PRODUCTION', 'production_qty_produced', AnalyticsValueType.REALIZED).value;
      const rejected = this.getMetric(periodMetrics, 'PRODUCTION', 'production_qty_rejected', AnalyticsValueType.REALIZED).value;
      const plannedCost = this.getMetric(periodMetrics, 'PRODUCTION', 'production_planned_cost', AnalyticsValueType.FORECAST).value;
      const actualCost = this.getMetric(periodMetrics, 'PRODUCTION', 'production_actual_cost', AnalyticsValueType.REALIZED).value;
      const materialCost = this.getMetric(periodMetrics, 'PRODUCTION', 'production_material_cost', AnalyticsValueType.REALIZED).value;
      const mins = this.getMetric(periodMetrics, 'PRODUCTION', 'production_minutes', AnalyticsValueType.REALIZED).value;

      kpis.push(
        {
          key: 'production_qty_planned',
          label: 'Produção Planejada (Qtd)',
          unit: 'QUANTITY',
          value: round2(planned),
          valueType: 'FORECAST',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'production_orders',
        },
        {
          key: 'production_qty_produced',
          label: 'Produção Realizada (Qtd)',
          unit: 'QUANTITY',
          value: round2(produced),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'production_orders',
        },
        {
          key: 'production_efficiency',
          label: 'Eficiência Operacional',
          unit: 'PERCENT',
          value: round2(planned > 0 ? (produced / planned) * 100 : 0),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'production_orders',
        },
        {
          key: 'production_qty_rejected',
          label: 'Perdas e Rejeições',
          unit: 'QUANTITY',
          value: round2(rejected),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'production_orders',
        },
        {
          key: 'production_hours',
          label: 'Tempo de Produção (Horas)',
          unit: 'HOURS',
          value: round2(mins / 60),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'production_reports',
        },
        {
          key: 'production_cost_variance',
          label: 'Custo Realizado vs Planejado',
          unit: 'CURRENCY',
          value: round2(actualCost),
          previousValue: round2(plannedCost),
          deltaValue: round2(actualCost - plannedCost),
          deltaPercent: plannedCost > 0 ? round2(((actualCost - plannedCost) / plannedCost) * 100) : 0,
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'production_orders + production_material_issues',
        },
        {
          key: 'production_material_cost',
          label: 'Consumo de Materiais',
          unit: 'CURRENCY',
          value: round2(materialCost),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'production_material_issues',
        },
      );

      const byStatus = new Map<string, { label: string; count: number; produced: number; cost: number }>();
      for (const f of facts.filter((x) => x.factType === 'PRODUCTION_ORDER')) {
        const cur = byStatus.get(f.status) ?? { label: f.status, count: 0, produced: 0, cost: 0 };
        cur.count += 1;
        cur.produced += toNumber(f.quantityPrimary);
        cur.cost += toNumber(f.amountPrimary);
        byStatus.set(f.status, cur);
      }
      breakdowns.push({
        key: 'production_status',
        title: 'Ordens de Produção por Situação',
        columns: ['Status', 'Ordens', 'Qtd Produzida', 'Custo Real (R$)'],
        rows: Array.from(byStatus.values()).map((r) => ({
          label: r.label,
          count: r.count,
          produced: round2(r.produced),
          cost: round2(r.cost),
        })),
      });
    } else if (domain === 'LOGISTICS') {
      const deliveries = this.getMetric(periodMetrics, 'LOGISTICS', 'logistics_deliveries_completed', AnalyticsValueType.REALIZED).value;
      const onTime = this.getMetric(periodMetrics, 'LOGISTICS', 'logistics_on_time_count', AnalyticsValueType.REALIZED).value;
      const occs = this.getMetric(periodMetrics, 'LOGISTICS', 'logistics_occurrences_count', AnalyticsValueType.REALIZED).value;
      const freightReal = this.getMetric(periodMetrics, 'LOGISTICS', 'logistics_freight_cost', AnalyticsValueType.REALIZED).value;
      const freightPlan = this.getMetric(periodMetrics, 'LOGISTICS', 'logistics_freight_cost', AnalyticsValueType.FORECAST).value;

      kpis.push(
        {
          key: 'logistics_deliveries_completed',
          label: 'Entregas Concluídas',
          unit: 'COUNT',
          value: deliveries,
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'logistics_loads (DELIVERED)',
        },
        {
          key: 'logistics_on_time_rate',
          label: 'Cumprimento de Prazo (OTD)',
          unit: 'PERCENT',
          value: round2(deliveries > 0 ? (onTime / deliveries) * 100 : 0),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'logistics_loads',
        },
        {
          key: 'logistics_occurrences_count',
          label: 'Ocorrências Logísticas',
          unit: 'COUNT',
          value: occs,
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'logistics_occurrences',
        },
        {
          key: 'logistics_freight_realized',
          label: 'Frete Realizado (R$)',
          unit: 'CURRENCY',
          value: round2(freightReal),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'logistics_loads',
        },
        {
          key: 'logistics_freight_planned',
          label: 'Frete em Trânsito (Previsto)',
          unit: 'CURRENCY',
          value: round2(freightPlan),
          valueType: 'FORECAST',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'logistics_loads',
        },
      );

      const carrierMap = new Map<string, { label: string; loads: number; onTime: number; freight: number }>();
      for (const f of periodFacts.filter((x) => x.factType === 'LOGISTICS_LOAD')) {
        const label = f.partnerLabel || 'Frota Própria';
        const cur = carrierMap.get(label) ?? { label, loads: 0, onTime: 0, freight: 0 };
        cur.loads += 1;
        if ((f.attributesJson as Record<string, unknown> | null)?.onTime === true) cur.onTime += 1;
        cur.freight += toNumber(f.amountPrimary);
        carrierMap.set(label, cur);
      }
      breakdowns.push({
        key: 'carriers_performance',
        title: 'Desempenho por Transportadora',
        columns: ['Transportadora', 'Cargas', 'No Prazo', 'Frete Total (R$)'],
        rows: Array.from(carrierMap.values()).map((r) => ({
          label: r.label,
          loads: r.loads,
          onTime: r.onTime,
          freight: round2(r.freight),
        })),
      });
    } else if (domain === 'PROJECTS' || domain === 'CONTRACTS') {
      const prjSnap =
        domain === 'PROJECTS'
          ? snapshotMetrics
          : await this.queryMetricMap(user.organizationId, {
              domains: [AnalyticsDomain.PROJECTS],
              companyId: scope.companyId,
              branchId: scope.branchId,
            });
      const prjPeriod =
        domain === 'PROJECTS'
          ? periodMetrics
          : await this.queryMetricMap(user.organizationId, {
              domains: [AnalyticsDomain.PROJECTS],
              companyId: scope.companyId,
              branchId: scope.branchId,
              from: window.from,
              to: window.to,
            });
      const ctrSnap =
        domain === 'CONTRACTS'
          ? snapshotMetrics
          : await this.queryMetricMap(user.organizationId, {
              domains: [AnalyticsDomain.CONTRACTS],
              companyId: scope.companyId,
              branchId: scope.branchId,
            });

      const budgetPlanned = this.getMetric(prjSnap, 'PROJECTS', 'projects_budget_planned', AnalyticsValueType.FORECAST).value;
      const budgetActual = this.getMetric(prjSnap, 'PROJECTS', 'projects_budget_actual', AnalyticsValueType.REALIZED).value;
      const progMetric = this.getMetric(prjSnap, 'PROJECTS', 'projects_progress_sum', AnalyticsValueType.ESTIMATED);
      const avgProgress = progMetric.count > 0 ? progMetric.value / progMetric.count : 0;
      const approvedHours = this.getMetric(prjPeriod, 'PROJECTS', 'projects_approved_hours', AnalyticsValueType.REALIZED).value;
      const contractsVal = this.getMetric(ctrSnap, 'CONTRACTS', 'contracts_active_value', AnalyticsValueType.REALIZED).value;
      const obligationsPending = this.getMetric(ctrSnap, 'CONTRACTS', 'contracts_pending_obligations', AnalyticsValueType.FORECAST).value;

      kpis.push(
        {
          key: 'projects_budget_planned',
          label: 'Orçamento Planejado de Projetos',
          unit: 'CURRENCY',
          value: round2(budgetPlanned),
          valueType: 'FORECAST',
          basis: 'SNAPSHOT',
          domain: 'PROJECTS',
          sourceOrigin: 'projects + project_budgets',
        },
        {
          key: 'projects_budget_actual',
          label: 'Custo Realizado de Projetos',
          unit: 'CURRENCY',
          value: round2(budgetActual),
          valueType: 'REALIZED',
          basis: 'SNAPSHOT',
          domain: 'PROJECTS',
          sourceOrigin: 'project_budget_lines',
        },
        {
          key: 'projects_avg_progress',
          label: 'Progresso Médio dos Projetos',
          unit: 'PERCENT',
          value: round2(avgProgress),
          valueType: 'ESTIMATED',
          basis: 'SNAPSHOT',
          domain: 'PROJECTS',
          sourceOrigin: 'projects (percent_complete)',
        },
        {
          key: 'projects_approved_hours',
          label: 'Horas Aprovadas no Período',
          unit: 'HOURS',
          value: round2(approvedHours),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain: 'PROJECTS',
          sourceOrigin: 'project_timesheets (APPROVED)',
        },
        {
          key: 'contracts_active_value',
          label: 'Carteira Ativa de Contratos',
          unit: 'CURRENCY',
          value: round2(contractsVal),
          valueType: 'REALIZED',
          basis: 'SNAPSHOT',
          domain: 'CONTRACTS',
          sourceOrigin: 'contracts (ACTIVE/APPROVED)',
        },
        {
          key: 'contracts_pending_obligations',
          label: 'Obrigações Contratuais Pendentes',
          unit: 'COUNT',
          value: obligationsPending,
          valueType: 'FORECAST',
          basis: 'SNAPSHOT',
          domain: 'CONTRACTS',
          sourceOrigin: 'contract_obligations',
        },
      );

      const statusMap = new Map<string, { label: string; count: number; budget: number }>();
      for (const f of facts.filter((x) => x.factType === 'PROJECT' || x.factType === 'CONTRACT')) {
        const key = `${f.factType}:${f.status}`;
        const cur = statusMap.get(key) ?? { label: `${f.factType} · ${f.status}`, count: 0, budget: 0 };
        cur.count += 1;
        cur.budget += toNumber(f.amountSecondary || f.amountPrimary);
        statusMap.set(key, cur);
      }
      breakdowns.push({
        key: 'projects_contracts_status',
        title: 'Projetos e Contratos por Situação',
        columns: ['Grupo / Status', 'Registros', 'Valor/Orçamento (R$)'],
        rows: Array.from(statusMap.values()).map((r) => ({ label: r.label, count: r.count, value: round2(r.budget) })),
      });
    } else if (domain === 'HR') {
      const headcount = this.getMetric(snapshotMetrics, 'HR', 'hr_active_headcount', AnalyticsValueType.REALIZED).value;
      const leaveDays = this.getMetric(periodMetrics, 'HR', 'hr_leave_days', AnalyticsValueType.REALIZED).value;
      const openPos = this.getMetric(snapshotMetrics, 'HR', 'hr_open_positions', AnalyticsValueType.FORECAST).value;
      const candActive = this.getMetric(snapshotMetrics, 'HR', 'hr_candidates_active', AnalyticsValueType.FORECAST).value;
      const compMetric = this.getMetric(snapshotMetrics, 'HR', 'hr_competency_level_sum', AnalyticsValueType.REALIZED);

      kpis.push(
        {
          key: 'hr_active_headcount',
          label: 'Quadro Ativo (Anonimizado)',
          unit: 'COUNT',
          value: headcount,
          valueType: 'REALIZED',
          basis: 'SNAPSHOT',
          domain,
          sourceOrigin: 'hr_employees (sem PII/salário)',
        },
        {
          key: 'hr_leave_days',
          label: 'Dias de Ausência Aprovados',
          unit: 'DAYS',
          value: leaveDays,
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'hr_leave_requests',
        },
        {
          key: 'hr_open_positions',
          label: 'Vagas Abertas (Previsto)',
          unit: 'COUNT',
          value: openPos,
          valueType: 'FORECAST',
          basis: 'SNAPSHOT',
          domain,
          sourceOrigin: 'hr_job_openings',
        },
        {
          key: 'hr_candidates_active',
          label: 'Candidatos em Recrutamento',
          unit: 'COUNT',
          value: candActive,
          valueType: 'FORECAST',
          basis: 'SNAPSHOT',
          domain,
          sourceOrigin: 'hr_candidates',
        },
      );

      if (canSeeCompetencies) {
        kpis.push({
          key: 'hr_competency_avg',
          label: 'Nível Médio de Competências',
          unit: 'SCORE',
          value: round2(compMetric.count > 0 ? compMetric.value / compMetric.count : 0),
          valueType: 'REALIZED',
          basis: 'SNAPSHOT',
          domain,
          sourceOrigin: 'hr_competency_assessments',
        });
      }

      const deptMap = new Map<string, { label: string; headcount: number; leaveDays: number }>();
      for (const f of facts) {
        if (f.factType === 'HR_HEADCOUNT' && (f.status === 'ACTIVE' || f.status === 'ON_LEAVE')) {
          const dept = f.departmentLabel || 'Sem Departamento';
          const cur = deptMap.get(dept) ?? { label: dept, headcount: 0, leaveDays: 0 };
          cur.headcount += 1;
          deptMap.set(dept, cur);
        }
        if (f.factType === 'HR_LEAVE' && f.valueType === AnalyticsValueType.REALIZED) {
          const dept = f.departmentLabel || 'Sem Departamento';
          const cur = deptMap.get(dept) ?? { label: dept, headcount: 0, leaveDays: 0 };
          cur.leaveDays += toNumber(f.quantityPrimary);
          deptMap.set(dept, cur);
        }
      }
      const deptRowsRaw = Array.from(deptMap.values());
      const deptRows = canDrilldown
        ? deptRowsRaw
        : deptRowsRaw.reduce<Array<{ label: string; headcount: number; leaveDays: number }>>((acc, row) => {
            if (row.headcount > 0 && row.headcount < 3) {
              const bucket = acc.find((x) => x.label === 'Outros Departamentos (< 3 colaboradores)');
              if (bucket) {
                bucket.headcount += row.headcount;
                bucket.leaveDays += row.leaveDays;
              } else {
                acc.push({
                  label: 'Outros Departamentos (< 3 colaboradores)',
                  headcount: row.headcount,
                  leaveDays: row.leaveDays,
                });
              }
            } else {
              acc.push(row);
            }
            return acc;
          }, []);

      breakdowns.push({
        key: 'hr_departments',
        title: 'Distribuição por Departamento (Sem Dados Pessoais)',
        columns: ['Departamento', 'Colaboradores Ativos', 'Dias de Ausência'],
        rows: deptRows.map((r) => ({
          label: r.label,
          headcount: r.headcount,
          leaveDays: r.leaveDays,
        })),
      });
    } else if (domain === 'FISCAL') {
      const authVal = this.getMetric(periodMetrics, 'FISCAL', 'fiscal_documents_total', AnalyticsValueType.REALIZED).value;
      const prepVal = this.getMetric(periodMetrics, 'FISCAL', 'fiscal_documents_total', AnalyticsValueType.FORECAST).value;
      const debits = this.getMetric(periodMetrics, 'FISCAL', 'fiscal_debits', AnalyticsValueType.REALIZED).value;
      const credits = this.getMetric(periodMetrics, 'FISCAL', 'fiscal_credits', AnalyticsValueType.REALIZED).value;
      const net = this.getMetric(periodMetrics, 'FISCAL', 'fiscal_net_payable', AnalyticsValueType.REALIZED).value;
      const divs = this.getMetric(snapshotMetrics, 'FISCAL', 'fiscal_open_divergences', AnalyticsValueType.REALIZED).value;

      kpis.push(
        {
          key: 'fiscal_authorized_total',
          label: 'Documentos Autorizados (Realizado)',
          unit: 'CURRENCY',
          value: round2(authVal),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'fiscal_documents (AUTHORIZED_EXTERNAL)',
        },
        {
          key: 'fiscal_prepared_total',
          label: 'Em Preparação Fiscal (Previsto)',
          unit: 'CURRENCY',
          value: round2(prepVal),
          valueType: 'FORECAST',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'fiscal_documents (PREPARED/VALIDATED)',
        },
        {
          key: 'fiscal_debits',
          label: 'Débitos Apurados',
          unit: 'CURRENCY',
          value: round2(debits),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'fiscal_apurations',
        },
        {
          key: 'fiscal_credits',
          label: 'Créditos Apurados',
          unit: 'CURRENCY',
          value: round2(credits),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'fiscal_apurations',
        },
        {
          key: 'fiscal_net_payable',
          label: 'Saldo Líquido Apurado',
          unit: 'CURRENCY',
          value: round2(net),
          valueType: 'REALIZED',
          basis: 'PERIOD_FLOW',
          domain,
          sourceOrigin: 'fiscal_apurations',
        },
        {
          key: 'fiscal_open_divergences',
          label: 'Divergências Abertas',
          unit: 'COUNT',
          value: divs,
          valueType: 'REALIZED',
          basis: 'SNAPSHOT',
          domain,
          sourceOrigin: 'fiscal_divergences',
        },
      );

      const statusMap = new Map<string, { label: string; count: number; total: number }>();
      for (const f of periodFacts.filter((x) => x.factType === 'FISCAL_DOCUMENT')) {
        const cur = statusMap.get(f.status) ?? { label: f.status, count: 0, total: 0 };
        cur.count += 1;
        cur.total += toNumber(f.amountPrimary);
        statusMap.set(f.status, cur);
      }
      breakdowns.push({
        key: 'fiscal_status',
        title: 'Documentos Fiscais por Situação',
        columns: ['Situação', 'Documentos', 'Valor Total (R$)'],
        rows: Array.from(statusMap.values()).map((r) => ({ label: r.label, count: r.count, value: round2(r.total) })),
      });
    }

    return {
      domain,
      label: ANALYTICS_DOMAIN_ACCESS[domain].label,
      canDrilldown,
      period: {
        from: window.fromStr,
        to: window.toStr,
        compareFrom: window.compareFromStr ?? null,
        compareTo: window.compareToStr ?? null,
      },
      syncState: syncState ?? null,
      kpis,
      breakdowns,
    };
  }

  async getAnalyticalReport(user: AuthContext, query: AnalyticsFilterQueryDto) {
    const scope = await this.resolveScopeFilter(user.organizationId, query.companyId, query.branchId);
    const window = this.resolvePeriodWindow(query);

    const allowedDomains = ANALYTICS_DOMAINS.filter((d) =>
      this.hasPermission(user, ANALYTICS_DOMAIN_ACCESS[d].analyticsPermission),
    );

    let targetDomains = allowedDomains as AnalyticsDomain[];
    if (query.domain) {
      this.assertDomainReadAccess(user, query.domain);
      targetDomains = [query.domain as AnalyticsDomain];
    }

    if (targetDomains.length === 0) {
      return {
        items: [],
        total: 0,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 25,
      };
    }

    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 25));

    const where: Prisma.AnalyticsDomainFactWhereInput = {
      organizationId: user.organizationId,
      domain: { in: targetDomains },
      bucketDate: { gte: window.from, lte: window.to },
      ...(scope.companyId ? { companyId: scope.companyId } : {}),
      ...(scope.branchId ? { branchId: scope.branchId } : {}),
      ...(query.factType ? { factType: query.factType } : {}),
      ...(query.valueType ? { valueType: query.valueType as AnalyticsValueType } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { sourceNumber: { contains: query.search, mode: 'insensitive' } },
              { partnerLabel: { contains: query.search, mode: 'insensitive' } },
              { itemLabel: { contains: query.search, mode: 'insensitive' } },
              { categoryLabel: { contains: query.search, mode: 'insensitive' } },
              { departmentLabel: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.analyticsDomainFact.findMany({
        where,
        orderBy: [{ bucketDate: 'desc' }, { projectedAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.analyticsDomainFact.count({ where }),
    ]);

    return {
      period: { from: window.fromStr, to: window.toStr },
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      items: items.map((f) => {
        const canDrill = this.hasAnyPermission(
          user,
          ANALYTICS_DOMAIN_ACCESS[f.domain as AnalyticsDomainCode].originPermissions,
        );
        return {
          id: f.id,
          domain: f.domain,
          factType: f.factType,
          sourceEntityType: f.sourceEntityType,
          sourceEntityId: f.sourceEntityId,
          sourceNumber: f.domain === 'HR' && !canDrill ? null : f.sourceNumber,
          partnerLabel: f.domain === 'HR' ? null : f.partnerLabel,
          itemLabel: f.itemLabel,
          categoryLabel: f.categoryLabel,
          costCenterLabel: f.costCenterLabel,
          departmentLabel: f.departmentLabel,
          status: f.status,
          valueType: f.valueType,
          bucketDate: formatUtcDate(f.bucketDate),
          amountPrimary: round2(toNumber(f.amountPrimary)),
          amountSecondary: round2(toNumber(f.amountSecondary)),
          quantityPrimary: round2(toNumber(f.quantityPrimary)),
          quantitySecondary: round2(toNumber(f.quantitySecondary)),
          canDrilldown: canDrill,
        };
      }),
    };
  }

  async getAuthorizedDrilldown(
    user: AuthContext,
    query: AnalyticsFilterQueryDto,
    correlationId?: string,
  ) {
    if (!query.domain) {
      throw new NotFoundException('Domínio obrigatório para drill-down operacional.');
    }
    const domain = query.domain as AnalyticsDomainCode;
    this.assertOriginDomainAccess(user, domain);

    if (
      domain === 'HR' &&
      query.factType === 'HR_COMPETENCY' &&
      !this.hasAnyPermission(user, [PERMISSIONS.HR_COMPETENCIES_READ, PERMISSIONS.HR_REPORTS_READ])
    ) {
      throw new ForbiddenException('Permissão de competências de RH necessária para detalhamento.');
    }

    const report = await this.getAnalyticalReport(user, query);

    await this.audit.record({
      ctx: user,
      action: 'ANALYTICS_DRILLDOWN_ACCESSED',
      resourceType: 'AnalyticsDomainFact',
      resourceId: domain,
      metadata: {
        domain,
        companyId: query.companyId ?? null,
        branchId: query.branchId ?? null,
        totalReturned: report.total,
      },
      requestId: correlationId,
    });

    return {
      ...report,
      originAuthorized: true,
      drilldownDomain: domain,
    };
  }

  async exportCsvReport(
    user: AuthContext,
    query: AnalyticsFilterQueryDto,
    correlationId?: string,
  ): Promise<{ filename: string; csv: string; rowCount: number }> {
    const scope = await this.resolveScopeFilter(user.organizationId, query.companyId, query.branchId);
    const window = this.resolvePeriodWindow(query);

    const allowedDomains = ANALYTICS_DOMAINS.filter(
      (d) =>
        this.hasPermission(user, ANALYTICS_DOMAIN_ACCESS[d].analyticsPermission) &&
        this.hasAnyPermission(user, ANALYTICS_DOMAIN_ACCESS[d].originPermissions),
    );

    let targetDomains = allowedDomains as AnalyticsDomain[];
    if (query.domain) {
      this.assertOriginDomainAccess(user, query.domain);
      targetDomains = [query.domain as AnalyticsDomain];
    }

    if (targetDomains.length === 0) {
      throw new ForbiddenException('Sem permissão nos domínios de origem para exportação CSV.');
    }

    const rows = await this.prisma.analyticsDomainFact.findMany({
      where: {
        organizationId: user.organizationId,
        domain: { in: targetDomains },
        bucketDate: { gte: window.from, lte: window.to },
        ...(scope.companyId ? { companyId: scope.companyId } : {}),
        ...(scope.branchId ? { branchId: scope.branchId } : {}),
        ...(query.valueType ? { valueType: query.valueType as AnalyticsValueType } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      orderBy: [{ bucketDate: 'desc' }, { domain: 'asc' }],
      take: 2000,
    });

    const header = [
      'Dominio',
      'TipoFato',
      'EntidadeOrigem',
      'Numero',
      'Data',
      'TipoValor',
      'Status',
      'Parceiro',
      'Item',
      'Categoria',
      'CentroCusto',
      'Departamento',
      'ValorPrincipal',
      'ValorSecundario',
      'QtdPrincipal',
    ].join(',');

    const lines = rows.map((r) =>
      [
        r.domain,
        r.factType,
        r.sourceEntityType,
        r.sourceNumber ?? '',
        formatUtcDate(r.bucketDate),
        r.valueType,
        r.status,
        r.domain === 'HR' ? '' : r.partnerLabel ?? '',
        r.itemLabel ?? '',
        r.categoryLabel ?? '',
        r.costCenterLabel ?? '',
        r.departmentLabel ?? '',
        round2(toNumber(r.amountPrimary)).toFixed(2),
        round2(toNumber(r.amountSecondary)).toFixed(2),
        round2(toNumber(r.quantityPrimary)).toFixed(2),
      ]
        .map(csvEscape)
        .join(','),
    );

    await this.audit.record({
      ctx: user,
      action: 'ANALYTICS_REPORT_EXPORTED',
      resourceType: 'AnalyticsExport',
      resourceId: query.domain ?? 'MULTI_DOMAIN',
      metadata: {
        domain: query.domain ?? 'ALL_AUTHORIZED',
        from: window.fromStr,
        to: window.toStr,
        companyId: scope.companyId ?? null,
        branchId: scope.branchId ?? null,
        rowCount: rows.length,
      },
      requestId: correlationId,
    });

    return {
      filename: `core-analytics-${(query.domain ?? 'geral').toLowerCase()}-${window.fromStr}-a-${window.toStr}.csv`,
      csv: [header, ...lines].join('\n'),
      rowCount: rows.length,
    };
  }

  async getOperationsStatus(user: AuthContext) {
    const [modelVersions, syncStates, jobRuns, reconciliations, pendingOutboxCount] =
      await Promise.all([
        this.prisma.analyticsModelVersion.findMany({ orderBy: [{ domain: 'asc' }, { version: 'desc' }] }),
        this.prisma.analyticsSyncState.findMany({
          where: { organizationId: user.organizationId },
          orderBy: { domain: 'asc' },
        }),
        this.prisma.analyticsJobRun.findMany({
          where: { organizationId: user.organizationId },
          orderBy: { startedAt: 'desc' },
          take: 25,
        }),
        this.prisma.analyticsReconciliationLog.findMany({
          where: { organizationId: user.organizationId },
          orderBy: { checkedAt: 'desc' },
          take: 30,
        }),
        this.prisma.outboxEvent.count({
          where: {
            organizationId: user.organizationId,
            status: { in: ['PENDING', 'FAILED'] },
          },
        }),
      ]);

    const totals = syncStates.reduce(
      (acc, s) => {
        acc.processed += s.eventsProcessedTotal;
        acc.deduplicated += s.eventsDeduplicatedTotal;
        acc.late += s.lateEventsTotal;
        acc.failed += s.failedEventsTotal;
        acc.maxLagSeconds = Math.max(acc.maxLagSeconds, s.dataLagSeconds);
        return acc;
      },
      { processed: 0, deduplicated: 0, late: 0, failed: 0, maxLagSeconds: 0 },
    );

    const lastFailure = jobRuns.find((j) => j.status === AnalyticsJobStatus.FAILED) ?? null;

    return {
      summary: {
        ...totals,
        pendingOutboxEvents: pendingOutboxCount,
        degradedCount: syncStates.filter((s) => s.status === 'DEGRADED').length,
        lastFailureAt: lastFailure?.startedAt ?? null,
        lastFailureMessage: lastFailure?.errorMessage ?? null,
      },
      modelVersions,
      syncStates,
      jobRuns,
      reconciliations,
    };
  }

  async triggerSync(user: AuthContext, dto: AnalyticsSyncRequestDto, correlationId?: string) {
    const result = await this.projection.syncOrganization(user.organizationId, {
      domain: dto.domain,
      rebuild: dto.rebuild,
      triggeredById: user.userId,
      reason: dto.reason ?? (dto.rebuild ? 'manual_full_rebuild' : 'manual_sync'),
    });

    await this.audit.record({
      ctx: user,
      action: dto.rebuild ? 'ANALYTICS_REBUILD_EXECUTED' : 'ANALYTICS_SYNC_EXECUTED',
      resourceType: 'AnalyticsSyncState',
      resourceId: dto.domain ?? 'ALL',
      metadata: {
        domain: dto.domain ?? 'ALL',
        rebuild: Boolean(dto.rebuild),
        syncedDomains: result.syncedDomains,
      },
      requestId: correlationId,
    });

    return result;
  }

  async triggerReconciliation(
    user: AuthContext,
    dto: AnalyticsReconcileRequestDto,
    correlationId?: string,
  ) {
    const result = await this.projection.reconcileOrganization(user.organizationId, {
      domain: dto.domain,
      autoFix: dto.autoFix,
      periodKey: dto.periodKey,
      checkedById: user.userId,
    });

    await this.audit.record({
      ctx: user,
      action: 'ANALYTICS_RECONCILIATION_EXECUTED',
      resourceType: 'AnalyticsReconciliation',
      resourceId: dto.domain ?? 'ALL',
      metadata: {
        domain: dto.domain ?? 'ALL',
        autoFix: Boolean(dto.autoFix),
        checkedCount: result.checkedCount,
        varianceCount: result.varianceCount,
      },
      requestId: correlationId,
    });

    return result;
  }
}
