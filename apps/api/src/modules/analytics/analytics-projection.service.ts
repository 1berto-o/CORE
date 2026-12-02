import {
  ANALYTICS_DOMAINS,
  AnalyticsDomainCode,
  EVENT_TYPES,
} from '@core/contracts';
import { Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AccountingEntryStatus,
  AnalyticsDomain,
  AnalyticsJobStatus,
  AnalyticsJobType,
  AnalyticsReconciliationStatus,
  AnalyticsSyncStatus,
  AnalyticsValueType,
  ContractObligationStatus,
  ContractStatus,
  CrmLeadStatus,
  CrmOpportunityStatus,
  FinanceMovementType,
  FiscalDivergenceStatus,
  FiscalDocumentStatus,
  GoodsReceiptStatus,
  HrCandidateStatus,
  HrEmploymentStatus,
  HrLeaveStatus,
  LoadStatus,
  OccurrenceStatus,
  PayableStatus,
  PodStatus,
  Prisma,
  ProductionOrderStatus,
  ProjectStatus,
  ProjectTimesheetStatus,
  PurchaseOrderStatus,
  QuotationStatus,
  ReceivableStatus,
  SalesOrderStatus,
  StockMovementType,
} from '@prisma/client';
import * as crypto from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ANALYTICS_MODEL_DEFINITIONS,
  resolveDomainsForOutboxEvent,
} from './analytics.constants';

interface FactInput {
  factKey: string;
  domain: AnalyticsDomain;
  factType: string;
  sourceEntityType: string;
  sourceEntityId: string;
  sourceNumber?: string | null;
  companyId?: string | null;
  branchId?: string | null;
  partnerId?: string | null;
  partnerLabel?: string | null;
  catalogItemId?: string | null;
  itemLabel?: string | null;
  categoryId?: string | null;
  categoryLabel?: string | null;
  costCenterId?: string | null;
  costCenterLabel?: string | null;
  departmentLabel?: string | null;
  status: string;
  valueType: AnalyticsValueType;
  bucketDate: Date;
  amountPrimary?: number;
  amountSecondary?: number;
  quantityPrimary?: number;
  quantitySecondary?: number;
  attributesJson?: Record<string, unknown>;
  sourceUpdatedAt?: Date | null;
}

interface MetricAccumulator {
  organizationId: string;
  companyId: string | null;
  branchId: string | null;
  scopeKey: string;
  domain: AnalyticsDomain;
  metricKey: string;
  bucketDate: Date;
  periodMonth: string;
  valueType: AnalyticsValueType;
  numericValue: number;
  recordCount: number;
  modelVersion: number;
}

function toNumber(v: Prisma.Decimal | number | string | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const n = typeof v === 'number' ? v : Number(v.toString());
  return Number.isFinite(n) ? n : 0;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function toUtcDate(dateLike: Date | string | null | undefined): Date {
  const d = dateLike ? new Date(dateLike) : new Date();
  const iso = d.toISOString().slice(0, 10);
  return new Date(`${iso}T00:00:00.000Z`);
}

function toPeriodMonth(d: Date): string {
  return d.toISOString().slice(0, 7);
}

function partnerDisplayName(p?: { tradeName?: string | null; legalName?: string | null } | null): string | null {
  if (!p) return null;
  return p.tradeName || p.legalName || null;
}

function buildScopeKey(companyId?: string | null, branchId?: string | null): string {
  return `${companyId || 'NONE'}:${branchId || 'NONE'}`;
}

function daysBetweenInclusive(start: Date, end: Date): number {
  const diffMs = toUtcDate(end).getTime() - toUtcDate(start).getTime();
  return Math.max(1, Math.round(diffMs / 86_400_000) + 1);
}

@Injectable()
export class AnalyticsProjectionService {
  private readonly logger = new Logger(AnalyticsProjectionService.name);
  private modelsSeeded = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  verifyWorkerSignature(ts?: string, sig?: string, subject?: string) {
    const dedicatedSecret = (
      this.config.get<string>('worker.internalSecret') ||
      process.env.WORKER_INTERNAL_SECRET ||
      ''
    ).trim();
    const allowLegacyFallback =
      this.config.get<boolean>('worker.allowLegacyJwtHmacFallback') ||
      process.env.WORKER_HMAC_LEGACY_FALLBACK === 'true';
    const nodeEnv = this.config.get<string>('app.nodeEnv') || process.env.NODE_ENV || 'development';

    let secret = dedicatedSecret;
    if (!secret) {
      if (nodeEnv === 'production' && !allowLegacyFallback) {
        throw new UnauthorizedException('WORKER_INTERNAL_SECRET não configurado.');
      }
      secret = (
        this.config.get<string>('auth.jwtAccessSecret') ||
        process.env.JWT_ACCESS_SECRET ||
        ''
      ).trim();
    }
    if (!secret) {
      throw new UnauthorizedException('Segredo interno do worker não configurado.');
    }
    if (!ts || !sig || !subject) {
      throw new UnauthorizedException('Assinatura interna do worker ausente.');
    }
    const tsNum = Number(ts);
    if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > 5 * 60_000) {
      throw new UnauthorizedException('Assinatura interna do worker expirada.');
    }
    const expected = crypto.createHmac('sha256', secret).update(`${ts}:${subject}`).digest('hex');
    const expectedBuf = Buffer.from(expected, 'utf8');
    const actualBuf = Buffer.from(sig, 'utf8');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      throw new UnauthorizedException('Assinatura interna do worker inválida.');
    }
  }

  async ensureModelVersions(): Promise<void> {
    if (this.modelsSeeded) return;
    for (const def of ANALYTICS_MODEL_DEFINITIONS) {
      await this.prisma.analyticsModelVersion.upsert({
        where: {
          domain_modelName_version: {
            domain: def.domain as AnalyticsDomain,
            modelName: def.modelName,
            version: def.version,
          },
        },
        update: {
          schemaDigest: def.schemaDigest,
          description: def.description,
          isActive: true,
        },
        create: {
          domain: def.domain as AnalyticsDomain,
          modelName: def.modelName,
          version: def.version,
          schemaDigest: def.schemaDigest,
          description: def.description,
          isActive: true,
        },
      });
    }
    this.modelsSeeded = true;
  }

  private getModelVersion(domain: AnalyticsDomainCode): number {
    return ANALYTICS_MODEL_DEFINITIONS.find((d) => d.domain === domain)?.version ?? 1;
  }

  async processOutboxEvent(outboxEventId: string) {
    const outbox = await this.prisma.outboxEvent.findUnique({ where: { id: outboxEventId } });
    if (!outbox) {
      throw new NotFoundException(`OutboxEvent ${outboxEventId} não encontrado.`);
    }
    if (!outbox.organizationId) {
      return { skipped: true, reason: 'no_organization', outboxEventId };
    }
    const domains = resolveDomainsForOutboxEvent(outbox.eventType);
    if (domains.length === 0) {
      return { skipped: true, reason: 'non_analytical_event', outboxEventId, eventType: outbox.eventType };
    }

    const results = [];
    for (const domain of domains) {
      const res = await this.processCustomEvent({
        organizationId: outbox.organizationId,
        domain,
        sourceEventKey: `outbox:${outbox.id}`,
        eventType: outbox.eventType,
        occurredAt: outbox.createdAt,
        outboxEventId: outbox.id,
      });
      results.push({ domain, ...res });
    }
    return { outboxEventId, eventType: outbox.eventType, results };
  }

  async processCustomEvent(input: {
    organizationId: string;
    domain: AnalyticsDomainCode;
    sourceEventKey: string;
    eventType: string;
    occurredAt: Date;
    outboxEventId?: string;
    correlationId?: string;
  }) {
    await this.ensureModelVersions();
    const startedAt = Date.now();
    const domainEnum = input.domain as AnalyticsDomain;
    const occurredAt = new Date(input.occurredAt);
    const payloadHash = crypto
      .createHash('sha256')
      .update(`${input.organizationId}:${input.domain}:${input.sourceEventKey}:${input.eventType}`)
      .digest('hex');

    const prevState = await this.prisma.analyticsSyncState.findUnique({
      where: { organizationId_domain: { organizationId: input.organizationId, domain: domainEnum } },
    });
    const isLateEvent = Boolean(prevState?.lastEventAt && occurredAt.getTime() < prevState.lastEventAt.getTime());

    // Idempotent insert in AnalyticsProcessedEvent (skipDuplicates avoids P2002 error noise)
    const inserted = await this.prisma.analyticsProcessedEvent.createMany({
      data: [
        {
          organizationId: input.organizationId,
          domain: domainEnum,
          projectionKey: input.domain,
          sourceEventKey: input.sourceEventKey,
          outboxEventId: input.outboxEventId ?? null,
          eventType: input.eventType,
          occurredAt,
          isLateEvent,
          payloadHash,
        },
      ],
      skipDuplicates: true,
    });

    if (inserted.count === 0) {
      await this.prisma.analyticsSyncState.upsert({
        where: { organizationId_domain: { organizationId: input.organizationId, domain: domainEnum } },
        update: { eventsDeduplicatedTotal: { increment: 1 } },
        create: {
          organizationId: input.organizationId,
          domain: domainEnum,
          modelVersion: this.getModelVersion(input.domain),
          status: AnalyticsSyncStatus.HEALTHY,
          eventsDeduplicatedTotal: 1,
        },
      });
      return { deduplicated: true, isLateEvent: false, sourceEventKey: input.sourceEventKey };
    }

    const syncRes = await this.syncDomain(input.organizationId, input.domain, {
      jobType: AnalyticsJobType.INCREMENTAL_EVENT,
      correlationId: input.correlationId,
      eventOccurredAt: occurredAt,
      isLateEvent,
    });

    const totalDurationMs = Date.now() - startedAt;
    return {
      deduplicated: false,
      isLateEvent,
      ...syncRes,
      durationMs: totalDurationMs,
    };
  }

  async syncOrganization(
    organizationId: string,
    opts?: {
      domain?: AnalyticsDomainCode;
      rebuild?: boolean;
      triggeredById?: string;
      reason?: string;
      jobType?: AnalyticsJobType;
    },
  ) {
    await this.ensureModelVersions();
    const targetDomains: AnalyticsDomainCode[] = opts?.domain ? [opts.domain] : [...ANALYTICS_DOMAINS];
    const results = [];
    for (const domain of targetDomains) {
      const res = await this.syncDomain(organizationId, domain, {
        jobType: opts?.jobType ?? (opts?.rebuild ? AnalyticsJobType.FULL_REBUILD : AnalyticsJobType.SCHEDULED_SYNC),
        triggeredById: opts?.triggeredById,
        reason: opts?.reason,
      });
      results.push(res);
    }
    return { organizationId, syncedDomains: results.length, results };
  }

  async syncAllActiveOrganizations() {
    const orgs = await this.prisma.organization.findMany({
      where: { status: 'ACTIVE', deletedAt: null },
      select: { id: true },
    });
    const out = [];
    for (const org of orgs) {
      try {
        const res = await this.syncOrganization(org.id, { jobType: AnalyticsJobType.SCHEDULED_SYNC });
        out.push({ organizationId: org.id, ok: true, syncedDomains: res.syncedDomains });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(`Scheduled analytics sync failed for org ${org.id}: ${msg}`);
        out.push({ organizationId: org.id, ok: false, error: msg });
      }
    }
    return out;
  }

  async syncDomain(
    organizationId: string,
    domain: AnalyticsDomainCode,
    opts?: {
      jobType?: AnalyticsJobType;
      triggeredById?: string;
      correlationId?: string;
      reason?: string;
      eventOccurredAt?: Date;
      isLateEvent?: boolean;
    },
  ) {
    await this.ensureModelVersions();
    const domainEnum = domain as AnalyticsDomain;
    const modelVersion = this.getModelVersion(domain);
    const jobType = opts?.jobType ?? AnalyticsJobType.SCHEDULED_SYNC;
    const startedAt = Date.now();

    const jobRun = await this.prisma.analyticsJobRun.create({
      data: {
        organizationId,
        jobType,
        domain: domainEnum,
        status: AnalyticsJobStatus.RUNNING,
        correlationId: opts?.correlationId ?? null,
        triggeredById: opts?.triggeredById ?? null,
        metadataJson: opts?.reason ? { reason: opts.reason } : {},
      },
    });

    await this.prisma.analyticsSyncState.upsert({
      where: { organizationId_domain: { organizationId, domain: domainEnum } },
      update: {
        status:
          jobType === AnalyticsJobType.FULL_REBUILD
            ? AnalyticsSyncStatus.REPROCESSING
            : AnalyticsSyncStatus.SYNCING,
        lastError: null,
      },
      create: {
        organizationId,
        domain: domainEnum,
        modelVersion,
        status:
          jobType === AnalyticsJobType.FULL_REBUILD
            ? AnalyticsSyncStatus.REPROCESSING
            : AnalyticsSyncStatus.SYNCING,
      },
    });

    try {
      const built = await this.buildDomainProjection(organizationId, domain, modelVersion);
      const metrics = this.buildMetricsFromAcc(organizationId, domainEnum, modelVersion, built.metricAcc);

      await this.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`analytics:${organizationId}:${domain}`}))`;

          await tx.analyticsDomainFact.deleteMany({
            where: { organizationId, domain: domainEnum },
          });
          await tx.analyticsDailyMetric.deleteMany({
            where: { organizationId, domain: domainEnum },
          });

          for (let i = 0; i < built.facts.length; i += 1000) {
            const batch = built.facts.slice(i, i + 1000);
            await tx.analyticsDomainFact.createMany({
              data: batch.map((f) => ({
                organizationId,
                factKey: f.factKey,
                domain: f.domain,
                factType: f.factType,
                sourceEntityType: f.sourceEntityType,
                sourceEntityId: f.sourceEntityId,
                sourceNumber: f.sourceNumber ?? null,
                companyId: f.companyId ?? null,
                branchId: f.branchId ?? null,
                partnerId: f.partnerId ?? null,
                partnerLabel: f.partnerLabel ?? null,
                catalogItemId: f.catalogItemId ?? null,
                itemLabel: f.itemLabel ?? null,
                categoryId: f.categoryId ?? null,
                categoryLabel: f.categoryLabel ?? null,
                costCenterId: f.costCenterId ?? null,
                costCenterLabel: f.costCenterLabel ?? null,
                departmentLabel: f.departmentLabel ?? null,
                status: f.status,
                valueType: f.valueType,
                bucketDate: toUtcDate(f.bucketDate),
                periodMonth: toPeriodMonth(toUtcDate(f.bucketDate)),
                amountPrimary: round4(f.amountPrimary ?? 0),
                amountSecondary: round4(f.amountSecondary ?? 0),
                quantityPrimary: round4(f.quantityPrimary ?? 0),
                quantitySecondary: round4(f.quantitySecondary ?? 0),
                attributesJson: (f.attributesJson ?? {}) as Prisma.InputJsonValue,
                modelVersion,
                sourceUpdatedAt: f.sourceUpdatedAt ?? null,
              })),
            });
          }

          for (let i = 0; i < metrics.length; i += 1000) {
            const batch = metrics.slice(i, i + 1000);
            await tx.analyticsDailyMetric.createMany({
              data: batch.map((m) => ({
                organizationId: m.organizationId,
                companyId: m.companyId,
                branchId: m.branchId,
                scopeKey: m.scopeKey,
                domain: m.domain,
                metricKey: m.metricKey,
                bucketDate: m.bucketDate,
                periodMonth: m.periodMonth,
                valueType: m.valueType,
                numericValue: round4(m.numericValue),
                recordCount: m.recordCount,
                modelVersion: m.modelVersion,
              })),
            });
          }
        },
        { maxWait: 20_000, timeout: 60_000 },
      );

      const finishedAt = new Date();
      const durationMs = Date.now() - startedAt;
      const existingState = await this.prisma.analyticsSyncState.findUnique({
        where: { organizationId_domain: { organizationId, domain: domainEnum } },
      });

      const candidateEventAt = opts?.eventOccurredAt ?? built.latestSourceEventAt ?? existingState?.lastEventAt ?? finishedAt;
      const effectiveLastEventAt =
        existingState?.lastEventAt && existingState.lastEventAt > candidateEventAt
          ? existingState.lastEventAt
          : candidateEventAt;
      const lagSeconds = Math.max(0, Math.round((finishedAt.getTime() - effectiveLastEventAt.getTime()) / 1000));

      await this.prisma.analyticsSyncState.update({
        where: { organizationId_domain: { organizationId, domain: domainEnum } },
        data: {
          modelVersion,
          status: AnalyticsSyncStatus.HEALTHY,
          lastSyncedAt: finishedAt,
          lastEventAt: effectiveLastEventAt,
          lastJobDurationMs: durationMs,
          eventsProcessedTotal: {
            increment: jobType === AnalyticsJobType.INCREMENTAL_EVENT ? 1 : 0,
          },
          lateEventsTotal: {
            increment: opts?.isLateEvent ? 1 : 0,
          },
          pendingEventsEstimate: 0,
          dataLagSeconds: Math.min(lagSeconds, 86_400 * 365),
          lastError: null,
        },
      });

      await this.prisma.analyticsJobRun.update({
        where: { id: jobRun.id },
        data: {
          status: AnalyticsJobStatus.SUCCEEDED,
          recordsRead: built.recordsRead,
          recordsWritten: built.facts.length + metrics.length,
          lateEventsHandled: opts?.isLateEvent ? 1 : 0,
          durationMs,
          finishedAt,
        },
      });

      return {
        domain,
        jobRunId: jobRun.id,
        factsCount: built.facts.length,
        metricsCount: metrics.length,
        durationMs,
      };
    } catch (err) {
      const finishedAt = new Date();
      const durationMs = Date.now() - startedAt;
      const message = err instanceof Error ? err.message : String(err);

      await this.prisma.analyticsSyncState.upsert({
        where: { organizationId_domain: { organizationId, domain: domainEnum } },
        update: {
          status: AnalyticsSyncStatus.DEGRADED,
          failedEventsTotal: { increment: 1 },
          lastJobDurationMs: durationMs,
          lastError: message.slice(0, 2000),
        },
        create: {
          organizationId,
          domain: domainEnum,
          modelVersion,
          status: AnalyticsSyncStatus.DEGRADED,
          failedEventsTotal: 1,
          lastJobDurationMs: durationMs,
          lastError: message.slice(0, 2000),
        },
      });

      await this.prisma.analyticsJobRun.update({
        where: { id: jobRun.id },
        data: {
          status: AnalyticsJobStatus.FAILED,
          durationMs,
          errorMessage: message.slice(0, 2000),
          finishedAt,
        },
      });

      try {
        await this.prisma.outboxEvent.create({
          data: {
            organizationId,
            eventType: EVENT_TYPES.ANALYTICS_JOB_FAILED,
            aggregateType: 'AnalyticsJobRun',
            aggregateId: jobRun.id,
            payload: { domain, jobRunId: jobRun.id, error: message.slice(0, 400) },
            idempotencyKey: `analytics:job_failed:${jobRun.id}`,
          },
        });
      } catch {
        // Never cascade telemetry outbox errors
      }

      throw err;
    }
  }

  private addMetric(
    map: Map<string, MetricAccumulator>,
    organizationId: string,
    domain: AnalyticsDomain,
    modelVersion: number,
    params: {
      companyId?: string | null;
      branchId?: string | null;
      metricKey: string;
      bucketDate: Date;
      valueType: AnalyticsValueType;
      value: number;
      count?: number;
    },
  ) {
    const d = toUtcDate(params.bucketDate);
    const scopeKey = buildScopeKey(params.companyId, params.branchId);
    const dateStr = d.toISOString().slice(0, 10);
    const key = `${scopeKey}|${params.metricKey}|${dateStr}|${params.valueType}`;
    const existing = map.get(key);
    if (existing) {
      existing.numericValue += params.value;
      existing.recordCount += params.count ?? 1;
    } else {
      map.set(key, {
        organizationId,
        companyId: params.companyId ?? null,
        branchId: params.branchId ?? null,
        scopeKey,
        domain,
        metricKey: params.metricKey,
        bucketDate: d,
        periodMonth: dateStr.slice(0, 7),
        valueType: params.valueType,
        numericValue: params.value,
        recordCount: params.count ?? 1,
        modelVersion,
      });
    }
  }

  private buildMetricsFromAcc(
    _orgId: string,
    _domain: AnalyticsDomain,
    _modelVersion: number,
    acc: Map<string, MetricAccumulator>,
  ): MetricAccumulator[] {
    return Array.from(acc.values());
  }

  private trackLatest(current: Date | null, candidate: Date | null | undefined): Date | null {
    if (!candidate) return current;
    const c = new Date(candidate);
    if (!current || c > current) return c;
    return current;
  }

  private async buildDomainProjection(
    organizationId: string,
    domain: AnalyticsDomainCode,
    modelVersion: number,
  ): Promise<{
    facts: FactInput[];
    metricAcc: Map<string, MetricAccumulator>;
    recordsRead: number;
    latestSourceEventAt: Date | null;
  }> {
    const facts: FactInput[] = [];
    const metricAcc = new Map<string, MetricAccumulator>();
    const domainEnum = domain as AnalyticsDomain;
    let recordsRead = 0;
    let latestSourceEventAt: Date | null = null;
    const todayUtc = toUtcDate(new Date());

    if (domain === 'COMMERCIAL') {
      const [orders, quotations] = await Promise.all([
        this.prisma.salesOrder.findMany({
          where: { organizationId },
          include: {
            partner: { select: { id: true, tradeName: true, legalName: true } },
            items: {
              select: {
                id: true,
                catalogItemId: true,
                itemCode: true,
                itemName: true,
                quantity: true,
                lineTotal: true,
              },
            },
          },
        }),
        this.prisma.quotation.findMany({
          where: { organizationId },
          include: { partner: { select: { id: true, tradeName: true, legalName: true } } },
        }),
      ]);
      recordsRead = orders.length + quotations.length;

      const realizedStatuses = new Set<SalesOrderStatus>([
        SalesOrderStatus.APPROVED,
        SalesOrderStatus.CONFIRMED,
        SalesOrderStatus.IN_FULFILLMENT,
        SalesOrderStatus.COMPLETED,
      ]);

      for (const order of orders) {
        const dt = order.confirmedAt ?? order.createdAt;
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, order.updatedAt);
        const total = toNumber(order.totalAmount);
        const discount = toNumber(order.discountAmount);
        const isRealized = realizedStatuses.has(order.status);
        const isCancelled = order.status === SalesOrderStatus.CANCELLED;
        const valueType = isRealized
          ? AnalyticsValueType.REALIZED
          : AnalyticsValueType.FORECAST;
        const partnerLabel = partnerDisplayName(order.partner);

        facts.push({
          factKey: `COMM:SO:${order.id}`,
          domain: domainEnum,
          factType: isCancelled ? 'SALES_ORDER_CANCELLED' : 'SALES_ORDER',
          sourceEntityType: 'SalesOrder',
          sourceEntityId: order.id,
          sourceNumber: order.number,
          companyId: order.companyId,
          branchId: order.branchId,
          partnerId: order.partnerId,
          partnerLabel,
          status: order.status,
          valueType,
          bucketDate: dt,
          amountPrimary: total,
          amountSecondary: discount,
          quantityPrimary: order.items.length,
          attributesJson: { subtotalAmount: toNumber(order.subtotalAmount) },
          sourceUpdatedAt: order.updatedAt,
        });

        if (isRealized) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: order.companyId,
            branchId: order.branchId,
            metricKey: 'sales_revenue',
            bucketDate: dt,
            valueType: AnalyticsValueType.REALIZED,
            value: total,
          });
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: order.companyId,
            branchId: order.branchId,
            metricKey: 'sales_discount',
            bucketDate: dt,
            valueType: AnalyticsValueType.REALIZED,
            value: discount,
          });
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: order.companyId,
            branchId: order.branchId,
            metricKey: 'sales_orders_count',
            bucketDate: dt,
            valueType: AnalyticsValueType.REALIZED,
            value: 1,
          });

          for (const item of order.items) {
            facts.push({
              factKey: `COMM:SOI:${item.id}`,
              domain: domainEnum,
              factType: 'SALES_ITEM_VOLUME',
              sourceEntityType: 'SalesOrder',
              sourceEntityId: order.id,
              sourceNumber: order.number,
              companyId: order.companyId,
              branchId: order.branchId,
              partnerId: order.partnerId,
              partnerLabel,
              catalogItemId: item.catalogItemId,
              itemLabel: `${item.itemCode} - ${item.itemName}`,
              status: order.status,
              valueType: AnalyticsValueType.REALIZED,
              bucketDate: dt,
              amountPrimary: toNumber(item.lineTotal),
              quantityPrimary: toNumber(item.quantity),
              sourceUpdatedAt: order.updatedAt,
            });
          }
        } else if (!isCancelled) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: order.companyId,
            branchId: order.branchId,
            metricKey: 'sales_pipeline_amount',
            bucketDate: dt,
            valueType: AnalyticsValueType.FORECAST,
            value: total,
          });
        }
      }

      for (const q of quotations) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, q.updatedAt);
        const isConverted = q.status === QuotationStatus.CONVERTED;
        const val = toNumber(q.totalAmount);
        facts.push({
          factKey: `COMM:QT:${q.id}`,
          domain: domainEnum,
          factType: 'QUOTATION',
          sourceEntityType: 'Quotation',
          sourceEntityId: q.id,
          sourceNumber: q.number,
          companyId: q.companyId,
          branchId: q.branchId,
          partnerId: q.partnerId,
          partnerLabel: partnerDisplayName(q.partner),
          status: q.status,
          valueType: isConverted ? AnalyticsValueType.REALIZED : AnalyticsValueType.FORECAST,
          bucketDate: q.createdAt,
          amountPrimary: val,
          amountSecondary: toNumber(q.discountAmount),
          sourceUpdatedAt: q.updatedAt,
        });
        if (q.status !== QuotationStatus.CANCELLED && q.status !== QuotationStatus.REJECTED) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: q.companyId,
            branchId: q.branchId,
            metricKey: isConverted ? 'quotations_converted_count' : 'quotations_open_count',
            bucketDate: q.createdAt,
            valueType: isConverted ? AnalyticsValueType.REALIZED : AnalyticsValueType.FORECAST,
            value: 1,
          });
        }
      }
    } else if (domain === 'CRM') {
      const [leads, opps] = await Promise.all([
        this.prisma.crmLead.findMany({ where: { organizationId, deletedAt: null } }),
        this.prisma.crmOpportunity.findMany({
          where: { organizationId },
          include: {
            partner: { select: { id: true, tradeName: true, legalName: true } },
            pipeline: { select: { name: true } },
            stage: { select: { name: true, sequence: true } },
          },
        }),
      ]);
      recordsRead = leads.length + opps.length;

      for (const lead of leads) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, lead.updatedAt);
        const isConverted = lead.status === CrmLeadStatus.CONVERTED;
        const dt = lead.convertedAt ?? lead.createdAt;
        facts.push({
          factKey: `CRM:LEAD:${lead.id}`,
          domain: domainEnum,
          factType: 'CRM_LEAD',
          sourceEntityType: 'CrmLead',
          sourceEntityId: lead.id,
          sourceNumber: lead.companyName || lead.name,
          partnerId: lead.partnerId,
          partnerLabel: lead.companyName || lead.name,
          status: lead.status,
          valueType: isConverted ? AnalyticsValueType.REALIZED : AnalyticsValueType.FORECAST,
          bucketDate: dt,
          quantityPrimary: 1,
          attributesJson: { source: lead.source, segment: lead.segment },
          sourceUpdatedAt: lead.updatedAt,
        });
        this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
          metricKey: 'crm_leads_total',
          bucketDate: dt,
          valueType: AnalyticsValueType.REALIZED,
          value: 1,
        });
        if (isConverted) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            metricKey: 'crm_leads_converted',
            bucketDate: dt,
            valueType: AnalyticsValueType.REALIZED,
            value: 1,
          });
        }
      }

      for (const opp of opps) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, opp.updatedAt);
        const amount = toNumber(opp.amount);
        const prob = toNumber(opp.probability);
        const weighted = round4((amount * prob) / 100);
        const dt = opp.convertedAt ?? opp.expectedCloseDate ?? opp.createdAt;
        const valueType =
          opp.status === CrmOpportunityStatus.WON
            ? AnalyticsValueType.REALIZED
            : opp.status === CrmOpportunityStatus.OPEN
              ? AnalyticsValueType.FORECAST
              : AnalyticsValueType.ESTIMATED;

        facts.push({
          factKey: `CRM:OPP:${opp.id}`,
          domain: domainEnum,
          factType: 'CRM_OPPORTUNITY',
          sourceEntityType: 'CrmOpportunity',
          sourceEntityId: opp.id,
          sourceNumber: opp.number,
          companyId: opp.companyId,
          partnerId: opp.partnerId,
          partnerLabel: partnerDisplayName(opp.partner) || opp.title,
          categoryLabel: opp.pipeline?.name ?? null,
          status: opp.status,
          valueType,
          bucketDate: dt,
          amountPrimary: amount,
          amountSecondary: weighted,
          quantityPrimary: 1,
          attributesJson: {
            title: opp.title,
            pipelineName: opp.pipeline?.name,
            stageName: opp.stage?.name,
            stageSequence: opp.stage?.sequence,
            probability: prob,
            source: opp.source,
          },
          sourceUpdatedAt: opp.updatedAt,
        });

        if (opp.status === CrmOpportunityStatus.WON) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: opp.companyId,
            metricKey: 'crm_won_amount',
            bucketDate: dt,
            valueType: AnalyticsValueType.REALIZED,
            value: amount,
          });
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: opp.companyId,
            metricKey: 'crm_won_count',
            bucketDate: dt,
            valueType: AnalyticsValueType.REALIZED,
            value: 1,
          });
        } else if (opp.status === CrmOpportunityStatus.LOST) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: opp.companyId,
            metricKey: 'crm_lost_count',
            bucketDate: dt,
            valueType: AnalyticsValueType.REALIZED,
            value: 1,
          });
        } else if (opp.status === CrmOpportunityStatus.OPEN) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: opp.companyId,
            metricKey: 'crm_pipeline_amount',
            bucketDate: dt,
            valueType: AnalyticsValueType.FORECAST,
            value: amount,
          });
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: opp.companyId,
            metricKey: 'crm_weighted_pipeline',
            bucketDate: dt,
            valueType: AnalyticsValueType.ESTIMATED,
            value: weighted,
          });
        }
      }
    } else if (domain === 'FINANCE') {
      const [payables, receivables, movements] = await Promise.all([
        this.prisma.payable.findMany({
          where: { organizationId },
          include: {
            partner: { select: { id: true, tradeName: true, legalName: true } },
            category: { select: { id: true, name: true } },
            costCenter: { select: { id: true, name: true } },
          },
        }),
        this.prisma.receivable.findMany({
          where: { organizationId },
          include: {
            partner: { select: { id: true, tradeName: true, legalName: true } },
            category: { select: { id: true, name: true } },
            costCenter: { select: { id: true, name: true } },
          },
        }),
        this.prisma.financeMovement.findMany({
          where: { organizationId },
          include: {
            financeAccount: { select: { id: true, name: true, branchId: true } },
          },
        }),
      ]);
      recordsRead = payables.length + receivables.length + movements.length;

      const agingLabel = (dueDate: Date): string => {
        const days = Math.floor((todayUtc.getTime() - toUtcDate(dueDate).getTime()) / 86_400_000);
        if (days <= 0) return 'A_VENCER';
        if (days <= 30) return '1_30_DIAS';
        if (days <= 60) return '31_60_DIAS';
        if (days <= 90) return '61_90_DIAS';
        return 'ACIMA_90_DIAS';
      };

      for (const p of payables) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, p.updatedAt);
        const orig = toNumber(p.originalAmount);
        const open = toNumber(p.openAmount);
        const paid = toNumber(p.paidAmount);
        const isCancelled = p.status === PayableStatus.CANCELLED;
        const isOverdue = !isCancelled && open > 0 && toUtcDate(p.dueDate) < todayUtc;
        const bucket = agingLabel(p.dueDate);

        facts.push({
          factKey: `FIN:AP:${p.id}`,
          domain: domainEnum,
          factType: 'PAYABLE',
          sourceEntityType: 'Payable',
          sourceEntityId: p.id,
          sourceNumber: p.number,
          companyId: p.companyId,
          branchId: p.branchId,
          partnerId: p.partnerId,
          partnerLabel: partnerDisplayName(p.partner),
          categoryId: p.categoryId,
          categoryLabel: p.category?.name ?? 'Sem categoria',
          costCenterId: p.costCenterId,
          costCenterLabel: p.costCenter?.name ?? 'Sem centro de custo',
          status: isOverdue && p.status !== PayableStatus.OVERDUE ? 'OVERDUE' : p.status,
          valueType: open === 0 && paid > 0 ? AnalyticsValueType.REALIZED : AnalyticsValueType.FORECAST,
          bucketDate: p.dueDate,
          amountPrimary: orig,
          amountSecondary: open,
          quantityPrimary: paid,
          attributesJson: { overdue: isOverdue, agingBucket: bucket, dueDate: p.dueDate.toISOString().slice(0, 10) },
          sourceUpdatedAt: p.updatedAt,
        });

        if (!isCancelled) {
          if (open > 0) {
            this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
              companyId: p.companyId,
              branchId: p.branchId,
              metricKey: 'payables_open',
              bucketDate: p.dueDate,
              valueType: AnalyticsValueType.FORECAST,
              value: open,
            });
          }
          if (paid > 0) {
            this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
              companyId: p.companyId,
              branchId: p.branchId,
              metricKey: 'payables_paid',
              bucketDate: p.dueDate,
              valueType: AnalyticsValueType.REALIZED,
              value: paid,
            });
          }
          if (isOverdue) {
            this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
              companyId: p.companyId,
              branchId: p.branchId,
              metricKey: 'payables_overdue',
              bucketDate: p.dueDate,
              valueType: AnalyticsValueType.REALIZED,
              value: open,
            });
          }
        }
      }

      for (const r of receivables) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, r.updatedAt);
        const orig = toNumber(r.originalAmount);
        const open = toNumber(r.openAmount);
        const received = toNumber(r.receivedAmount);
        const isCancelled = r.status === ReceivableStatus.CANCELLED;
        const isOverdue = !isCancelled && open > 0 && toUtcDate(r.dueDate) < todayUtc;
        const bucket = agingLabel(r.dueDate);

        facts.push({
          factKey: `FIN:AR:${r.id}`,
          domain: domainEnum,
          factType: 'RECEIVABLE',
          sourceEntityType: 'Receivable',
          sourceEntityId: r.id,
          sourceNumber: r.number,
          companyId: r.companyId,
          branchId: r.branchId,
          partnerId: r.partnerId,
          partnerLabel: partnerDisplayName(r.partner),
          categoryId: r.categoryId,
          categoryLabel: r.category?.name ?? 'Sem categoria',
          costCenterId: r.costCenterId,
          costCenterLabel: r.costCenter?.name ?? 'Sem centro de custo',
          status: isOverdue && r.status !== ReceivableStatus.OVERDUE ? 'OVERDUE' : r.status,
          valueType: open === 0 && received > 0 ? AnalyticsValueType.REALIZED : AnalyticsValueType.FORECAST,
          bucketDate: r.dueDate,
          amountPrimary: orig,
          amountSecondary: open,
          quantityPrimary: received,
          attributesJson: { overdue: isOverdue, agingBucket: bucket, dueDate: r.dueDate.toISOString().slice(0, 10) },
          sourceUpdatedAt: r.updatedAt,
        });

        if (!isCancelled) {
          if (open > 0) {
            this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
              companyId: r.companyId,
              branchId: r.branchId,
              metricKey: 'receivables_open',
              bucketDate: r.dueDate,
              valueType: AnalyticsValueType.FORECAST,
              value: open,
            });
          }
          if (received > 0) {
            this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
              companyId: r.companyId,
              branchId: r.branchId,
              metricKey: 'receivables_received',
              bucketDate: r.dueDate,
              valueType: AnalyticsValueType.REALIZED,
              value: received,
            });
          }
          if (isOverdue) {
            this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
              companyId: r.companyId,
              branchId: r.branchId,
              metricKey: 'receivables_overdue',
              bucketDate: r.dueDate,
              valueType: AnalyticsValueType.REALIZED,
              value: open,
            });
          }
        }
      }

      for (const m of movements) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, m.createdAt);
        const amt = toNumber(m.amount);
        const isIn = m.type === FinanceMovementType.IN || m.type === FinanceMovementType.TRANSFER_IN;
        const isOut = m.type === FinanceMovementType.OUT || m.type === FinanceMovementType.TRANSFER_OUT;
        const signed = isOut ? -amt : amt;

        facts.push({
          factKey: `FIN:MV:${m.id}`,
          domain: domainEnum,
          factType: 'CASH_MOVEMENT',
          sourceEntityType: 'FinanceMovement',
          sourceEntityId: m.id,
          sourceNumber: m.financeAccount?.name ?? m.type,
          companyId: m.companyId,
          branchId: m.financeAccount?.branchId ?? null,
          categoryLabel: m.financeAccount?.name ?? 'Conta',
          status: m.type,
          valueType: AnalyticsValueType.REALIZED,
          bucketDate: m.postedAt,
          amountPrimary: signed,
          amountSecondary: amt,
          attributesJson: { movementType: m.type },
          sourceUpdatedAt: m.createdAt,
        });

        if (m.type === FinanceMovementType.IN) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: m.companyId,
            branchId: m.financeAccount?.branchId ?? null,
            metricKey: 'cash_inflow',
            bucketDate: m.postedAt,
            valueType: AnalyticsValueType.REALIZED,
            value: amt,
          });
        } else if (m.type === FinanceMovementType.OUT) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: m.companyId,
            branchId: m.financeAccount?.branchId ?? null,
            metricKey: 'cash_outflow',
            bucketDate: m.postedAt,
            valueType: AnalyticsValueType.REALIZED,
            value: amt,
          });
        }
        if (isIn || isOut) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: m.companyId,
            branchId: m.financeAccount?.branchId ?? null,
            metricKey: 'cash_net_flow',
            bucketDate: m.postedAt,
            valueType: AnalyticsValueType.REALIZED,
            value: m.type === FinanceMovementType.IN ? amt : m.type === FinanceMovementType.OUT ? -amt : 0,
          });
        }
      }
    } else if (domain === 'ACCOUNTING') {
      const entries = await this.prisma.accountingEntry.findMany({
        where: { organizationId, status: AccountingEntryStatus.POSTED },
        include: {
          lines: {
            include: {
              account: { select: { code: true, name: true, accountType: true } },
            },
          },
        },
      });
      recordsRead = entries.length;

      for (const entry of entries) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, entry.postedAt ?? entry.updatedAt);
        const totalDebit = toNumber(entry.totalDebit);
        const totalCredit = toNumber(entry.totalCredit);
        facts.push({
          factKey: `ACC:ENT:${entry.id}`,
          domain: domainEnum,
          factType: 'ACCOUNTING_ENTRY',
          sourceEntityType: 'AccountingEntry',
          sourceEntityId: entry.id,
          sourceNumber: entry.number,
          companyId: entry.companyId,
          branchId: entry.branchId,
          categoryLabel: entry.entryOrigin,
          status: entry.status,
          valueType: AnalyticsValueType.REALIZED,
          bucketDate: entry.competenceDate,
          amountPrimary: totalDebit,
          amountSecondary: totalCredit,
          quantityPrimary: entry.lines.length,
          attributesJson: { memo: entry.memo, isClosingEntry: entry.isClosingEntry },
          sourceUpdatedAt: entry.updatedAt,
        });

        this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
          companyId: entry.companyId,
          branchId: entry.branchId,
          metricKey: 'accounting_posted_debit',
          bucketDate: entry.competenceDate,
          valueType: AnalyticsValueType.REALIZED,
          value: totalDebit,
        });

        for (const line of entry.lines) {
          const amt = toNumber(line.amount);
          const acctType = line.account.accountType;
          if (acctType === 'REVENUE') {
            this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
              companyId: entry.companyId,
              branchId: line.branchId ?? entry.branchId,
              metricKey: 'accounting_revenue',
              bucketDate: entry.competenceDate,
              valueType: AnalyticsValueType.REALIZED,
              value: line.nature === 'CREDIT' ? amt : -amt,
            });
          } else if (acctType === 'EXPENSE' || acctType === 'COST') {
            this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
              companyId: entry.companyId,
              branchId: line.branchId ?? entry.branchId,
              metricKey: acctType === 'COST' ? 'accounting_cost' : 'accounting_expense',
              bucketDate: entry.competenceDate,
              valueType: AnalyticsValueType.REALIZED,
              value: line.nature === 'DEBIT' ? amt : -amt,
            });
          }
        }
      }
    } else if (domain === 'INVENTORY') {
      const [balances, movements] = await Promise.all([
        this.prisma.stockBalance.findMany({
          where: { organizationId },
          include: {
            warehouse: { select: { id: true, name: true, branchId: true } },
            catalogItem: {
              select: {
                id: true,
                code: true,
                name: true,
                minStockQty: true,
                category: { select: { id: true, name: true } },
              },
            },
          },
        }),
        this.prisma.stockMovement.findMany({
          where: { organizationId },
          include: {
            warehouse: { select: { id: true, name: true, branchId: true } },
            catalogItem: { select: { id: true, code: true, name: true } },
          },
        }),
      ]);
      recordsRead = balances.length + movements.length;

      for (const b of balances) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, b.updatedAt);
        const onHand = toNumber(b.onHand);
        const reserved = toNumber(b.reserved);
        const blocked = toNumber(b.blocked);
        const unitCost = toNumber(b.avgUnitCost);
        const available = onHand - reserved - blocked;
        const minQty = toNumber(b.catalogItem.minStockQty);
        const isRupture = available <= 0 || (minQty > 0 && available < minQty);
        const stockValue = round4(onHand * unitCost);

        facts.push({
          factKey: `INV:BAL:${b.id}`,
          domain: domainEnum,
          factType: 'STOCK_BALANCE',
          sourceEntityType: 'StockBalance',
          sourceEntityId: b.id,
          sourceNumber: b.catalogItem.code,
          companyId: b.companyId,
          branchId: b.warehouse?.branchId ?? null,
          catalogItemId: b.catalogItemId,
          itemLabel: `${b.catalogItem.code} - ${b.catalogItem.name}`,
          categoryId: b.catalogItem.category?.id ?? null,
          categoryLabel: b.catalogItem.category?.name ?? b.warehouse.name,
          status: isRupture ? 'RUPTURE' : blocked > 0 ? 'BLOCKED_PARTIAL' : 'OK',
          valueType: AnalyticsValueType.REALIZED,
          bucketDate: todayUtc,
          amountPrimary: stockValue,
          amountSecondary: unitCost,
          quantityPrimary: onHand,
          quantitySecondary: reserved,
          attributesJson: {
            blocked,
            available,
            minStockQty: minQty,
            isRupture,
            warehouseName: b.warehouse.name,
          },
          sourceUpdatedAt: b.updatedAt,
        });

        this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
          companyId: b.companyId,
          branchId: b.warehouse?.branchId ?? null,
          metricKey: 'inventory_stock_value',
          bucketDate: todayUtc,
          valueType: AnalyticsValueType.REALIZED,
          value: stockValue,
        });
        this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
          companyId: b.companyId,
          branchId: b.warehouse?.branchId ?? null,
          metricKey: 'inventory_on_hand_qty',
          bucketDate: todayUtc,
          valueType: AnalyticsValueType.REALIZED,
          value: onHand,
        });
        this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
          companyId: b.companyId,
          branchId: b.warehouse?.branchId ?? null,
          metricKey: 'inventory_reserved_qty',
          bucketDate: todayUtc,
          valueType: AnalyticsValueType.REALIZED,
          value: reserved,
        });
        this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
          companyId: b.companyId,
          branchId: b.warehouse?.branchId ?? null,
          metricKey: 'inventory_blocked_qty',
          bucketDate: todayUtc,
          valueType: AnalyticsValueType.REALIZED,
          value: blocked,
        });
        if (isRupture) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: b.companyId,
            branchId: b.warehouse?.branchId ?? null,
            metricKey: 'inventory_rupture_count',
            bucketDate: todayUtc,
            valueType: AnalyticsValueType.REALIZED,
            value: 1,
          });
        }
      }

      const outboundTypes = new Set<StockMovementType>([
        StockMovementType.SHIPMENT,
        StockMovementType.ISSUE,
        StockMovementType.SCRAP,
        StockMovementType.ADJUST_NEG,
      ]);

      for (const mv of movements) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, mv.createdAt);
        const qty = toNumber(mv.quantity);
        const val = round4(qty * toNumber(mv.unitCost));
        facts.push({
          factKey: `INV:MV:${mv.id}`,
          domain: domainEnum,
          factType: 'STOCK_MOVEMENT',
          sourceEntityType: 'StockMovement',
          sourceEntityId: mv.id,
          sourceNumber: mv.catalogItem.code,
          companyId: mv.companyId,
          branchId: mv.warehouse?.branchId ?? null,
          catalogItemId: mv.catalogItemId,
          itemLabel: `${mv.catalogItem.code} - ${mv.catalogItem.name}`,
          categoryLabel: mv.warehouse.name,
          status: mv.type,
          valueType: AnalyticsValueType.REALIZED,
          bucketDate: mv.createdAt,
          amountPrimary: val,
          quantityPrimary: qty,
          attributesJson: { type: mv.type, sourceDocType: mv.sourceDocType },
          sourceUpdatedAt: mv.createdAt,
        });

        this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
          companyId: mv.companyId,
          branchId: mv.warehouse?.branchId ?? null,
          metricKey: 'inventory_movements_count',
          bucketDate: mv.createdAt,
          valueType: AnalyticsValueType.REALIZED,
          value: 1,
        });
        if (outboundTypes.has(mv.type)) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: mv.companyId,
            branchId: mv.warehouse?.branchId ?? null,
            metricKey: 'inventory_outbound_qty',
            bucketDate: mv.createdAt,
            valueType: AnalyticsValueType.REALIZED,
            value: qty,
          });
        }
      }
    } else if (domain === 'PURCHASING') {
      const [pos, receipts] = await Promise.all([
        this.prisma.purchaseOrder.findMany({
          where: { organizationId },
          include: { partner: { select: { id: true, tradeName: true, legalName: true } } },
        }),
        this.prisma.goodsReceipt.findMany({
          where: { organizationId },
          include: {
            warehouse: { select: { branchId: true } },
            purchaseOrder: {
              select: {
                branchId: true,
                partnerId: true,
                partner: { select: { tradeName: true, legalName: true } },
              },
            },
            items: {
              select: {
                quantityReceived: true,
                quantityRejected: true,
                unitCost: true,
              },
            },
          },
        }),
      ]);
      recordsRead = pos.length + receipts.length;

      for (const po of pos) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, po.updatedAt);
        const total = toNumber(po.totalAmount);
        const isRealized =
          po.status === PurchaseOrderStatus.RECEIVED ||
          po.status === PurchaseOrderStatus.PARTIALLY_RECEIVED;
        const isCancelled = po.status === PurchaseOrderStatus.CANCELLED;
        const valueType = isRealized ? AnalyticsValueType.REALIZED : AnalyticsValueType.FORECAST;

        facts.push({
          factKey: `PUR:PO:${po.id}`,
          domain: domainEnum,
          factType: 'PURCHASE_ORDER',
          sourceEntityType: 'PurchaseOrder',
          sourceEntityId: po.id,
          sourceNumber: po.number,
          companyId: po.companyId,
          branchId: po.branchId,
          partnerId: po.partnerId,
          partnerLabel: partnerDisplayName(po.partner),
          status: po.status,
          valueType,
          bucketDate: po.createdAt,
          amountPrimary: total,
          sourceUpdatedAt: po.updatedAt,
        });

        if (!isCancelled) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: po.companyId,
            branchId: po.branchId,
            metricKey: isRealized ? 'purchasing_realized_amount' : 'purchasing_open_amount',
            bucketDate: po.createdAt,
            valueType,
            value: total,
          });
        }
      }

      for (const gr of receipts) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, gr.updatedAt);
        const branchId = gr.warehouse?.branchId ?? gr.purchaseOrder?.branchId ?? null;
        const qtyRecv = gr.items.reduce((s, x) => s + toNumber(x.quantityReceived), 0);
        const qtyRej = gr.items.reduce((s, x) => s + toNumber(x.quantityRejected), 0);
        const val = gr.items.reduce(
          (s, x) => s + toNumber(x.quantityReceived) * toNumber(x.unitCost),
          0,
        );
        const dt = gr.confirmedAt ?? gr.createdAt;
        const isConfirmed = gr.status === GoodsReceiptStatus.CONFIRMED;

        facts.push({
          factKey: `PUR:GR:${gr.id}`,
          domain: domainEnum,
          factType: 'GOODS_RECEIPT',
          sourceEntityType: 'GoodsReceipt',
          sourceEntityId: gr.id,
          sourceNumber: gr.number,
          companyId: gr.companyId,
          branchId,
          partnerId: gr.purchaseOrder?.partnerId ?? null,
          partnerLabel: partnerDisplayName(gr.purchaseOrder?.partner),
          status: gr.status,
          valueType: isConfirmed ? AnalyticsValueType.REALIZED : AnalyticsValueType.FORECAST,
          bucketDate: dt,
          amountPrimary: val,
          quantityPrimary: qtyRecv,
          quantitySecondary: qtyRej,
          sourceUpdatedAt: gr.updatedAt,
        });

        if (isConfirmed) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: gr.companyId,
            branchId,
            metricKey: 'purchasing_received_qty',
            bucketDate: dt,
            valueType: AnalyticsValueType.REALIZED,
            value: qtyRecv,
          });
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: gr.companyId,
            branchId,
            metricKey: 'purchasing_rejected_qty',
            bucketDate: dt,
            valueType: AnalyticsValueType.REALIZED,
            value: qtyRej,
          });
        }
      }
    } else if (domain === 'PRODUCTION') {
      const [orders, catalogItems, reports, issues] = await Promise.all([
        this.prisma.productionOrder.findMany({ where: { organizationId } }),
        this.prisma.catalogItem.findMany({
          where: { organizationId },
          select: { id: true, code: true, name: true },
        }),
        this.prisma.productionReport.findMany({
          where: { productionOrder: { organizationId }, reversedAt: null },
          include: {
            productionOrder: { select: { companyId: true, branchId: true, number: true, catalogItemId: true } },
          },
        }),
        this.prisma.productionMaterialIssue.findMany({
          where: { productionOrder: { organizationId } },
          include: {
            productionOrder: { select: { companyId: true, branchId: true, number: true } },
          },
        }),
      ]);
      const itemMap = new Map(catalogItems.map((i) => [i.id, `${i.code} - ${i.name}`]));
      recordsRead = orders.length + reports.length + issues.length;

      for (const op of orders) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, op.updatedAt);
        const dt = op.actualEnd ?? op.actualStart ?? op.plannedStart ?? op.createdAt;
        const qtyPlanned = toNumber(op.qtyPlanned);
        const qtyProduced = toNumber(op.qtyProduced);
        const qtyRejected = toNumber(op.qtyRejected);
        const plannedCost = toNumber(op.plannedCost);
        const actualCost = toNumber(op.actualCost);
        const isCompleted = op.status === ProductionOrderStatus.COMPLETED;
        const isCancelled = op.status === ProductionOrderStatus.CANCELLED;

        facts.push({
          factKey: `PROD:OP:${op.id}`,
          domain: domainEnum,
          factType: 'PRODUCTION_ORDER',
          sourceEntityType: 'ProductionOrder',
          sourceEntityId: op.id,
          sourceNumber: op.number,
          companyId: op.companyId,
          branchId: op.branchId,
          catalogItemId: op.catalogItemId,
          itemLabel: itemMap.get(op.catalogItemId) ?? op.number,
          status: op.status,
          valueType: isCompleted ? AnalyticsValueType.REALIZED : AnalyticsValueType.FORECAST,
          bucketDate: dt,
          amountPrimary: actualCost,
          amountSecondary: plannedCost,
          quantityPrimary: qtyProduced,
          quantitySecondary: qtyPlanned,
          attributesJson: { qtyRejected },
          sourceUpdatedAt: op.updatedAt,
        });

        if (!isCancelled) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: op.companyId,
            branchId: op.branchId,
            metricKey: 'production_qty_planned',
            bucketDate: dt,
            valueType: AnalyticsValueType.FORECAST,
            value: qtyPlanned,
          });
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: op.companyId,
            branchId: op.branchId,
            metricKey: 'production_qty_produced',
            bucketDate: dt,
            valueType: AnalyticsValueType.REALIZED,
            value: qtyProduced,
          });
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: op.companyId,
            branchId: op.branchId,
            metricKey: 'production_qty_rejected',
            bucketDate: dt,
            valueType: AnalyticsValueType.REALIZED,
            value: qtyRejected,
          });
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: op.companyId,
            branchId: op.branchId,
            metricKey: 'production_planned_cost',
            bucketDate: dt,
            valueType: AnalyticsValueType.FORECAST,
            value: plannedCost,
          });
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: op.companyId,
            branchId: op.branchId,
            metricKey: 'production_actual_cost',
            bucketDate: dt,
            valueType: AnalyticsValueType.REALIZED,
            value: actualCost,
          });
        }
      }

      for (const rep of reports) {
        const mins = toNumber(rep.setupMinutes) + toNumber(rep.runMinutes);
        this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
          companyId: rep.productionOrder.companyId,
          branchId: rep.productionOrder.branchId,
          metricKey: 'production_minutes',
          bucketDate: rep.reportedAt,
          valueType: AnalyticsValueType.REALIZED,
          value: mins,
        });
      }

      for (const iss of issues) {
        const qty = toNumber(iss.quantity);
        const cost = round4(qty * toNumber(iss.unitCost));
        const sign = iss.kind === 'RETURN' ? -1 : 1;
        this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
          companyId: iss.productionOrder.companyId,
          branchId: iss.productionOrder.branchId,
          metricKey: 'production_material_cost',
          bucketDate: iss.createdAt,
          valueType: AnalyticsValueType.REALIZED,
          value: cost * sign,
        });
      }
    } else if (domain === 'LOGISTICS') {
      const [loads, pods, occurrences] = await Promise.all([
        this.prisma.logisticsLoad.findMany({
          where: { organizationId },
          include: { carrier: { select: { id: true, name: true } } },
        }),
        this.prisma.proofOfDelivery.findMany({
          where: { organizationId },
          include: { load: { select: { branchId: true, carrierId: true, carrier: { select: { name: true } } } } },
        }),
        this.prisma.logisticsOccurrence.findMany({
          where: { organizationId },
          include: { load: { select: { branchId: true, carrierId: true, carrier: { select: { name: true } } } } },
        }),
      ]);
      recordsRead = loads.length + pods.length + occurrences.length;

      for (const load of loads) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, load.updatedAt);
        const dt = load.completedAt ?? load.actualArriveAt ?? load.plannedArriveAt ?? load.createdAt;
        const freightReal =
          toNumber(load.freightActual) > 0
            ? toNumber(load.freightActual)
            : toNumber(load.freightContracted) > 0
              ? toNumber(load.freightContracted)
              : toNumber(load.freightQuoted);
        const freightQuoted = toNumber(load.freightQuoted);
        const isDelivered = load.status === LoadStatus.DELIVERED;
        const isCancelled = load.status === LoadStatus.CANCELLED;
        const onTime =
          load.plannedArriveAt && load.actualArriveAt
            ? load.actualArriveAt.getTime() <= load.plannedArriveAt.getTime()
            : isDelivered
              ? true
              : null;

        facts.push({
          factKey: `LOG:LOAD:${load.id}`,
          domain: domainEnum,
          factType: 'LOGISTICS_LOAD',
          sourceEntityType: 'LogisticsLoad',
          sourceEntityId: load.id,
          sourceNumber: load.number,
          companyId: load.companyId,
          branchId: load.branchId,
          partnerId: load.carrierId,
          partnerLabel: load.carrier?.name ?? 'Frota Própria / Sem Transportadora',
          status: load.status,
          valueType: isDelivered ? AnalyticsValueType.REALIZED : AnalyticsValueType.FORECAST,
          bucketDate: dt,
          amountPrimary: freightReal,
          amountSecondary: freightQuoted,
          quantityPrimary: 1,
          attributesJson: { onTime, originLabel: load.originLabel, destLabel: load.destLabel },
          sourceUpdatedAt: load.updatedAt,
        });

        if (!isCancelled) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: load.companyId,
            branchId: load.branchId,
            metricKey: 'logistics_freight_cost',
            bucketDate: dt,
            valueType: isDelivered ? AnalyticsValueType.REALIZED : AnalyticsValueType.FORECAST,
            value: freightReal,
          });
          if (isDelivered) {
            this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
              companyId: load.companyId,
              branchId: load.branchId,
              metricKey: 'logistics_deliveries_completed',
              bucketDate: dt,
              valueType: AnalyticsValueType.REALIZED,
              value: 1,
            });
            if (onTime) {
              this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
                companyId: load.companyId,
                branchId: load.branchId,
                metricKey: 'logistics_on_time_count',
                bucketDate: dt,
                valueType: AnalyticsValueType.REALIZED,
                value: 1,
              });
            }
          }
        }
      }

      for (const pod of pods) {
        const dt = pod.deliveredAt ?? pod.createdAt;
        facts.push({
          factKey: `LOG:POD:${pod.id}`,
          domain: domainEnum,
          factType: 'PROOF_OF_DELIVERY',
          sourceEntityType: 'ProofOfDelivery',
          sourceEntityId: pod.id,
          sourceNumber: pod.number,
          companyId: pod.companyId,
          branchId: pod.load?.branchId ?? null,
          partnerId: pod.load?.carrierId ?? null,
          partnerLabel: pod.load?.carrier?.name ?? null,
          status: pod.status,
          valueType: pod.status === PodStatus.CONFIRMED ? AnalyticsValueType.REALIZED : AnalyticsValueType.FORECAST,
          bucketDate: dt,
          quantityPrimary: 1,
          sourceUpdatedAt: pod.updatedAt,
        });
      }

      for (const occ of occurrences) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, occ.updatedAt);
        facts.push({
          factKey: `LOG:OCC:${occ.id}`,
          domain: domainEnum,
          factType: 'LOGISTICS_OCCURRENCE',
          sourceEntityType: 'LogisticsOccurrence',
          sourceEntityId: occ.id,
          sourceNumber: occ.number,
          companyId: occ.companyId,
          branchId: occ.load?.branchId ?? null,
          partnerId: occ.load?.carrierId ?? null,
          partnerLabel: occ.load?.carrier?.name ?? null,
          categoryLabel: occ.category,
          status: occ.status,
          valueType: AnalyticsValueType.REALIZED,
          bucketDate: occ.createdAt,
          quantityPrimary: 1,
          attributesJson: { title: occ.title },
          sourceUpdatedAt: occ.updatedAt,
        });
        if (occ.status !== OccurrenceStatus.CANCELLED) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: occ.companyId,
            branchId: occ.load?.branchId ?? null,
            metricKey: 'logistics_occurrences_count',
            bucketDate: occ.createdAt,
            valueType: AnalyticsValueType.REALIZED,
            value: 1,
          });
        }
      }
    } else if (domain === 'PROJECTS') {
      const [projects, timesheets] = await Promise.all([
        this.prisma.project.findMany({
          where: { organizationId, deletedAt: null },
          include: {
            budgets: {
              where: { isActive: true },
              include: { lines: { select: { plannedAmount: true, actualAmount: true } } },
            },
          },
        }),
        this.prisma.projectTimesheet.findMany({
          where: { organizationId, status: ProjectTimesheetStatus.APPROVED },
          include: { project: { select: { branchId: true, number: true } } },
        }),
      ]);
      recordsRead = projects.length + timesheets.length;

      for (const proj of projects) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, proj.updatedAt);
        const linePlanned = proj.budgets.reduce(
          (s, b) => s + b.lines.reduce((ls, l) => ls + toNumber(l.plannedAmount), 0),
          0,
        );
        const planned = toNumber(proj.budgetAmount) > 0 ? toNumber(proj.budgetAmount) : linePlanned;
        const actual = proj.budgets.reduce(
          (s, b) => s + b.lines.reduce((ls, l) => ls + toNumber(l.actualAmount), 0),
          0,
        );
        const progress = toNumber(proj.percentComplete);
        const dt = proj.actualEndDate ?? proj.plannedEndDate ?? proj.createdAt;
        const isCompleted = proj.status === ProjectStatus.COMPLETED;
        const isCancelled = proj.status === ProjectStatus.CANCELLED;

        facts.push({
          factKey: `PRJ:PRJ:${proj.id}`,
          domain: domainEnum,
          factType: 'PROJECT',
          sourceEntityType: 'Project',
          sourceEntityId: proj.id,
          sourceNumber: proj.number,
          companyId: proj.companyId,
          branchId: proj.branchId,
          costCenterId: proj.costCenterId,
          categoryLabel: proj.priority,
          status: proj.status,
          valueType: isCompleted ? AnalyticsValueType.REALIZED : AnalyticsValueType.FORECAST,
          bucketDate: dt,
          amountPrimary: actual,
          amountSecondary: planned,
          quantityPrimary: progress,
          attributesJson: { name: proj.name },
          sourceUpdatedAt: proj.updatedAt,
        });

        if (!isCancelled) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: proj.companyId,
            branchId: proj.branchId,
            metricKey: 'projects_budget_planned',
            bucketDate: dt,
            valueType: AnalyticsValueType.FORECAST,
            value: planned,
          });
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: proj.companyId,
            branchId: proj.branchId,
            metricKey: 'projects_budget_actual',
            bucketDate: dt,
            valueType: AnalyticsValueType.REALIZED,
            value: actual,
          });
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: proj.companyId,
            branchId: proj.branchId,
            metricKey: 'projects_progress_sum',
            bucketDate: dt,
            valueType: AnalyticsValueType.ESTIMATED,
            value: progress,
          });
        }
      }

      for (const ts of timesheets) {
        this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
          companyId: ts.companyId,
          branchId: ts.project?.branchId ?? null,
          metricKey: 'projects_approved_hours',
          bucketDate: ts.workDate,
          valueType: AnalyticsValueType.REALIZED,
          value: toNumber(ts.hours),
        });
      }
    } else if (domain === 'CONTRACTS') {
      const [contracts, obligations] = await Promise.all([
        this.prisma.contract.findMany({
          where: { organizationId, deletedAt: null },
        }),
        this.prisma.contractObligation.findMany({
          where: { organizationId },
          include: { contract: { select: { companyId: true, branchId: true, number: true } } },
        }),
      ]);
      recordsRead = contracts.length + obligations.length;

      const activeStatuses = new Set<ContractStatus>([
        ContractStatus.ACTIVE,
        ContractStatus.APPROVED,
        ContractStatus.RENEWED,
      ]);

      for (const c of contracts) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, c.updatedAt);
        const val = toNumber(c.totalValue);
        const dt = c.startDate ?? c.createdAt;
        const isActive = activeStatuses.has(c.status);
        facts.push({
          factKey: `CTR:CTR:${c.id}`,
          domain: domainEnum,
          factType: 'CONTRACT',
          sourceEntityType: 'Contract',
          sourceEntityId: c.id,
          sourceNumber: c.number,
          companyId: c.companyId,
          branchId: c.branchId,
          costCenterId: c.costCenterId,
          categoryLabel: c.contractType,
          status: c.status,
          valueType: isActive ? AnalyticsValueType.REALIZED : AnalyticsValueType.FORECAST,
          bucketDate: dt,
          amountPrimary: val,
          attributesJson: { title: c.title, autoRenew: c.autoRenew },
          sourceUpdatedAt: c.updatedAt,
        });
        if (isActive) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: c.companyId,
            branchId: c.branchId,
            metricKey: 'contracts_active_value',
            bucketDate: dt,
            valueType: AnalyticsValueType.REALIZED,
            value: val,
          });
        }
      }

      for (const ob of obligations) {
        const isPending =
          ob.status === ContractObligationStatus.PENDING ||
          ob.status === ContractObligationStatus.IN_PROGRESS ||
          ob.status === ContractObligationStatus.OVERDUE;
        const dt = ob.dueDate ?? ob.createdAt;
        facts.push({
          factKey: `CTR:OBL:${ob.id}`,
          domain: domainEnum,
          factType: 'CONTRACT_OBLIGATION',
          sourceEntityType: 'ContractObligation',
          sourceEntityId: ob.id,
          sourceNumber: ob.contract?.number ?? null,
          companyId: ob.contract?.companyId ?? null,
          branchId: ob.contract?.branchId ?? null,
          status: ob.status,
          valueType: ob.status === ContractObligationStatus.FULFILLED ? AnalyticsValueType.REALIZED : AnalyticsValueType.FORECAST,
          bucketDate: dt,
          quantityPrimary: 1,
          attributesJson: { description: ob.description.slice(0, 120) },
          sourceUpdatedAt: ob.updatedAt,
        });
        if (isPending) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: ob.contract?.companyId ?? null,
            branchId: ob.contract?.branchId ?? null,
            metricKey: 'contracts_pending_obligations',
            bucketDate: dt,
            valueType: AnalyticsValueType.FORECAST,
            value: 1,
          });
        }
      }
    } else if (domain === 'HR') {
      // STRICT NON-PII / ZERO SALARY POLICY:
      // Never select fullName, email, phone, mobile, birthDate, documentCpf, addressJson, or baseSalary.
      const [employees, leaves, openings, candidates, assessments] = await Promise.all([
        this.prisma.hrEmployee.findMany({
          where: { organizationId, deletedAt: null },
          select: {
            id: true,
            number: true,
            companyId: true,
            branchId: true,
            costCenterId: true,
            employmentType: true,
            employmentStatus: true,
            hiredAt: true,
            terminatedAt: true,
            createdAt: true,
            updatedAt: true,
            department: { select: { name: true } },
          },
        }),
        this.prisma.hrLeaveRequest.findMany({
          where: { organizationId },
          select: {
            id: true,
            number: true,
            companyId: true,
            leaveType: true,
            status: true,
            startDate: true,
            endDate: true,
            updatedAt: true,
            employee: { select: { branchId: true, department: { select: { name: true } } } },
          },
        }),
        this.prisma.hrJobOpening.findMany({
          where: { organizationId },
          select: {
            id: true,
            title: true,
            isOpen: true,
            openedAt: true,
            requisition: { select: { companyId: true, branchId: true, headcount: true } },
          },
        }),
        this.prisma.hrCandidate.findMany({
          where: { organizationId },
          select: {
            id: true,
            companyId: true,
            status: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        this.prisma.hrCompetencyAssessment.findMany({
          where: { organizationId },
          select: {
            id: true,
            level: true,
            assessedAt: true,
            competency: { select: { id: true, name: true, category: true } },
            employee: { select: { companyId: true, branchId: true, department: { select: { name: true } } } },
          },
        }),
      ]);
      recordsRead = employees.length + leaves.length + openings.length + candidates.length + assessments.length;

      for (const emp of employees) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, emp.updatedAt);
        const dt = emp.hiredAt ?? emp.createdAt;
        const deptName = emp.department?.name ?? 'Sem Departamento';
        const isActive =
          emp.employmentStatus === HrEmploymentStatus.ACTIVE ||
          emp.employmentStatus === HrEmploymentStatus.ON_LEAVE;

        facts.push({
          factKey: `HR:EMP:${emp.id}`,
          domain: domainEnum,
          factType: 'HR_HEADCOUNT',
          sourceEntityType: 'HrEmployee',
          sourceEntityId: emp.id,
          sourceNumber: null,
          companyId: emp.companyId,
          branchId: emp.branchId,
          costCenterId: emp.costCenterId,
          departmentLabel: deptName,
          categoryLabel: emp.employmentType,
          status: emp.employmentStatus,
          valueType: AnalyticsValueType.REALIZED,
          bucketDate: dt,
          quantityPrimary: 1,
          attributesJson: { piiRedacted: true, employmentType: emp.employmentType },
          sourceUpdatedAt: emp.updatedAt,
        });

        if (isActive) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: emp.companyId,
            branchId: emp.branchId,
            metricKey: 'hr_active_headcount',
            bucketDate: dt,
            valueType: AnalyticsValueType.REALIZED,
            value: 1,
          });
        }
      }

      for (const lv of leaves) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, lv.updatedAt);
        const days = daysBetweenInclusive(lv.startDate, lv.endDate);
        const isApproved =
          lv.status === HrLeaveStatus.APPROVED || lv.status === HrLeaveStatus.COMPLETED;

        facts.push({
          factKey: `HR:LV:${lv.id}`,
          domain: domainEnum,
          factType: 'HR_LEAVE',
          sourceEntityType: 'HrLeaveRequest',
          sourceEntityId: lv.id,
          sourceNumber: null,
          companyId: lv.companyId,
          branchId: lv.employee?.branchId ?? null,
          departmentLabel: lv.employee?.department?.name ?? 'Sem Departamento',
          categoryLabel: lv.leaveType,
          status: lv.status,
          valueType: isApproved ? AnalyticsValueType.REALIZED : AnalyticsValueType.FORECAST,
          bucketDate: lv.startDate,
          quantityPrimary: days,
          attributesJson: { piiRedacted: true },
          sourceUpdatedAt: lv.updatedAt,
        });

        if (isApproved) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: lv.companyId,
            branchId: lv.employee?.branchId ?? null,
            metricKey: 'hr_leave_days',
            bucketDate: lv.startDate,
            valueType: AnalyticsValueType.REALIZED,
            value: days,
          });
        }
      }

      for (const op of openings) {
        facts.push({
          factKey: `HR:OPEN:${op.id}`,
          domain: domainEnum,
          factType: 'HR_RECRUITMENT_OPENING',
          sourceEntityType: 'HrJobOpening',
          sourceEntityId: op.id,
          sourceNumber: op.title.slice(0, 60),
          companyId: op.requisition?.companyId ?? null,
          branchId: op.requisition?.branchId ?? null,
          status: op.isOpen ? 'OPEN' : 'CLOSED',
          valueType: AnalyticsValueType.FORECAST,
          bucketDate: op.openedAt,
          quantityPrimary: op.requisition?.headcount ?? 1,
        });
        if (op.isOpen) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: op.requisition?.companyId ?? null,
            branchId: op.requisition?.branchId ?? null,
            metricKey: 'hr_open_positions',
            bucketDate: op.openedAt,
            valueType: AnalyticsValueType.FORECAST,
            value: op.requisition?.headcount ?? 1,
          });
        }
      }

      for (const cand of candidates) {
        const isActive =
          cand.status !== HrCandidateStatus.REJECTED && cand.status !== HrCandidateStatus.WITHDRAWN;
        if (isActive) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: cand.companyId,
            metricKey: 'hr_candidates_active',
            bucketDate: cand.createdAt,
            valueType: AnalyticsValueType.FORECAST,
            value: 1,
          });
        }
      }

      for (const asmt of assessments) {
        facts.push({
          factKey: `HR:COMP:${asmt.id}`,
          domain: domainEnum,
          factType: 'HR_COMPETENCY',
          sourceEntityType: 'HrCompetencyAssessment',
          sourceEntityId: asmt.id,
          companyId: asmt.employee?.companyId ?? null,
          branchId: asmt.employee?.branchId ?? null,
          departmentLabel: asmt.employee?.department?.name ?? 'Sem Departamento',
          categoryLabel: asmt.competency?.category ?? 'Geral',
          itemLabel: asmt.competency?.name ?? 'Competência',
          status: 'ASSESSED',
          valueType: AnalyticsValueType.REALIZED,
          bucketDate: asmt.assessedAt,
          quantityPrimary: asmt.level,
          attributesJson: { piiRedacted: true },
        });
        this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
          companyId: asmt.employee?.companyId ?? null,
          branchId: asmt.employee?.branchId ?? null,
          metricKey: 'hr_competency_level_sum',
          bucketDate: asmt.assessedAt,
          valueType: AnalyticsValueType.REALIZED,
          value: asmt.level,
        });
      }
    } else if (domain === 'FISCAL') {
      const [docs, apurations, divergences] = await Promise.all([
        this.prisma.fiscalDocument.findMany({
          where: { organizationId },
          include: { partner: { select: { id: true, tradeName: true, legalName: true } } },
        }),
        this.prisma.fiscalApuration.findMany({
          where: { organizationId },
          include: { period: { select: { code: true, startDate: true, status: true } } },
        }),
        this.prisma.fiscalDivergence.findMany({ where: { organizationId } }),
      ]);
      recordsRead = docs.length + apurations.length + divergences.length;

      for (const doc of docs) {
        latestSourceEventAt = this.trackLatest(latestSourceEventAt, doc.updatedAt);
        const total = toNumber(doc.totalDocument);
        const taxes = toNumber(doc.totalTaxes);
        const credit = toNumber(doc.totalCredit);
        const isAuthorized = doc.status === FiscalDocumentStatus.AUTHORIZED_EXTERNAL;
        const isPrepared =
          doc.status === FiscalDocumentStatus.PREPARED_UNTRANSMITTED ||
          doc.status === FiscalDocumentStatus.VALIDATED;
        const isCancelled =
          doc.status === FiscalDocumentStatus.CANCELLED ||
          doc.status === FiscalDocumentStatus.VOIDED_INUTILIZED;

        const valueType = isAuthorized
          ? AnalyticsValueType.REALIZED
          : isPrepared
            ? AnalyticsValueType.FORECAST
            : AnalyticsValueType.ESTIMATED;

        facts.push({
          factKey: `FISC:DOC:${doc.id}`,
          domain: domainEnum,
          factType: 'FISCAL_DOCUMENT',
          sourceEntityType: 'FiscalDocument',
          sourceEntityId: doc.id,
          sourceNumber: doc.number,
          companyId: doc.companyId,
          branchId: doc.branchId,
          partnerId: doc.partnerId,
          partnerLabel: partnerDisplayName(doc.partner),
          categoryLabel: `${doc.model} · ${doc.direction}`,
          status: doc.status,
          valueType,
          bucketDate: doc.competenceDate,
          amountPrimary: total,
          amountSecondary: taxes,
          quantityPrimary: credit,
          attributesJson: { model: doc.model, direction: doc.direction },
          sourceUpdatedAt: doc.updatedAt,
        });

        if (!isCancelled) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: doc.companyId,
            branchId: doc.branchId,
            metricKey: 'fiscal_documents_total',
            bucketDate: doc.competenceDate,
            valueType,
            value: total,
          });
        }
      }

      for (const ap of apurations) {
        const dt = ap.period?.startDate ?? ap.executedAt;
        const debits = toNumber(ap.totalDebits);
        const credits = toNumber(ap.totalCredits);
        const net = toNumber(ap.totalNetPayable);

        facts.push({
          factKey: `FISC:APUR:${ap.id}`,
          domain: domainEnum,
          factType: 'FISCAL_APURATION',
          sourceEntityType: 'FiscalApuration',
          sourceEntityId: ap.id,
          sourceNumber: ap.period?.code ?? `V${ap.version}`,
          companyId: ap.companyId,
          status: ap.status,
          valueType: AnalyticsValueType.REALIZED,
          bucketDate: dt,
          amountPrimary: debits,
          amountSecondary: credits,
          quantityPrimary: net,
        });

        this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
          companyId: ap.companyId,
          metricKey: 'fiscal_debits',
          bucketDate: dt,
          valueType: AnalyticsValueType.REALIZED,
          value: debits,
        });
        this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
          companyId: ap.companyId,
          metricKey: 'fiscal_credits',
          bucketDate: dt,
          valueType: AnalyticsValueType.REALIZED,
          value: credits,
        });
        this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
          companyId: ap.companyId,
          metricKey: 'fiscal_net_payable',
          bucketDate: dt,
          valueType: AnalyticsValueType.REALIZED,
          value: net,
        });
      }

      for (const div of divergences) {
        facts.push({
          factKey: `FISC:DIV:${div.id}`,
          domain: domainEnum,
          factType: 'FISCAL_DIVERGENCE',
          sourceEntityType: 'FiscalDivergence',
          sourceEntityId: div.id,
          sourceNumber: div.sourceDocNum ?? div.code,
          companyId: div.companyId,
          categoryLabel: div.severity,
          status: div.status,
          valueType: AnalyticsValueType.REALIZED,
          bucketDate: div.createdAt,
          amountPrimary: toNumber(div.expectedValue),
          amountSecondary: toNumber(div.actualValue),
          quantityPrimary: 1,
        });
        if (div.status === FiscalDivergenceStatus.OPEN) {
          this.addMetric(metricAcc, organizationId, domainEnum, modelVersion, {
            companyId: div.companyId,
            metricKey: 'fiscal_open_divergences',
            bucketDate: div.createdAt,
            valueType: AnalyticsValueType.REALIZED,
            value: 1,
          });
        }
      }
    }

    return { facts, metricAcc, recordsRead, latestSourceEventAt };
  }

  async reconcileOrganization(
    organizationId: string,
    opts?: {
      domain?: AnalyticsDomainCode;
      autoFix?: boolean;
      periodKey?: string;
      checkedById?: string;
    },
  ) {
    await this.ensureModelVersions();
    const periodKey = opts?.periodKey || 'ALL_TIME';
    const domains: AnalyticsDomainCode[] = opts?.domain ? [opts.domain] : [...ANALYTICS_DOMAINS];
    const results: Array<{
      domain: AnalyticsDomainCode;
      metricKey: string;
      transactionalValue: number;
      analyticalValue: number;
      deltaValue: number;
      status: AnalyticsReconciliationStatus;
    }> = [];

    for (const domain of domains) {
      const checks = await this.computeReconciliationChecks(organizationId, domain);
      let domainHasVariance = false;

      for (const check of checks) {
        const delta = round4(check.transactionalValue - check.analyticalValue);
        if (Math.abs(delta) > 0.01) {
          domainHasVariance = true;
        }
      }

      let wasAutoFixed = false;
      if (domainHasVariance && opts?.autoFix) {
        await this.syncDomain(organizationId, domain, {
          jobType: AnalyticsJobType.RECONCILIATION,
          triggeredById: opts.checkedById,
          reason: 'reconciliation_auto_fix',
        });
        wasAutoFixed = true;
      }

      const finalChecks = wasAutoFixed
        ? await this.computeReconciliationChecks(organizationId, domain)
        : checks;

      let domainStatus: AnalyticsReconciliationStatus = AnalyticsReconciliationStatus.MATCHED;
      for (const check of finalChecks) {
        const delta = round4(check.transactionalValue - check.analyticalValue);
        const status: AnalyticsReconciliationStatus =
          Math.abs(delta) > 0.01
            ? AnalyticsReconciliationStatus.VARIANCE_DETECTED
            : wasAutoFixed
              ? AnalyticsReconciliationStatus.AUTO_FIXED
              : AnalyticsReconciliationStatus.MATCHED;

        if (status === AnalyticsReconciliationStatus.VARIANCE_DETECTED) {
          domainStatus = AnalyticsReconciliationStatus.VARIANCE_DETECTED;
        } else if (status === AnalyticsReconciliationStatus.AUTO_FIXED && domainStatus === AnalyticsReconciliationStatus.MATCHED) {
          domainStatus = AnalyticsReconciliationStatus.AUTO_FIXED;
        }

        await this.prisma.analyticsReconciliationLog.create({
          data: {
            organizationId,
            domain: domain as AnalyticsDomain,
            periodKey,
            metricKey: check.metricKey,
            transactionalValue: round4(check.transactionalValue),
            analyticalValue: round4(check.analyticalValue),
            deltaValue: delta,
            status,
            checkedById: opts?.checkedById ?? null,
            detailsJson: { autoFixRequested: Boolean(opts?.autoFix) },
          },
        });

        results.push({
          domain,
          metricKey: check.metricKey,
          transactionalValue: round4(check.transactionalValue),
          analyticalValue: round4(check.analyticalValue),
          deltaValue: delta,
          status,
        });
      }

      await this.prisma.analyticsSyncState.upsert({
        where: { organizationId_domain: { organizationId, domain: domain as AnalyticsDomain } },
        update: {
          lastReconciledAt: new Date(),
          reconciliationStatus: domainStatus,
        },
        create: {
          organizationId,
          domain: domain as AnalyticsDomain,
          modelVersion: this.getModelVersion(domain),
          lastReconciledAt: new Date(),
          reconciliationStatus: domainStatus,
        },
      });
    }

    await this.prisma.analyticsJobRun.create({
      data: {
        organizationId,
        jobType: AnalyticsJobType.RECONCILIATION,
        domain: opts?.domain ? (opts.domain as AnalyticsDomain) : null,
        status: AnalyticsJobStatus.SUCCEEDED,
        recordsRead: results.length,
        recordsWritten: results.length,
        triggeredById: opts?.checkedById ?? null,
        finishedAt: new Date(),
      },
    });

    try {
      await this.prisma.outboxEvent.create({
        data: {
          organizationId,
          eventType: EVENT_TYPES.ANALYTICS_RECONCILIATION_COMPLETED,
          aggregateType: 'AnalyticsReconciliation',
          aggregateId: organizationId,
          payload: {
            domain: opts?.domain ?? 'ALL',
            checkedCount: results.length,
            varianceCount: results.filter((r) => r.status === AnalyticsReconciliationStatus.VARIANCE_DETECTED).length,
          },
          idempotencyKey: `analytics:reconcile:${organizationId}:${Date.now()}`,
        },
      });
    } catch {
      // Telemetry outbox failure never breaks reconciliation
    }

    return {
      organizationId,
      periodKey,
      checkedCount: results.length,
      matchedCount: results.filter((r) => r.status !== AnalyticsReconciliationStatus.VARIANCE_DETECTED).length,
      varianceCount: results.filter((r) => r.status === AnalyticsReconciliationStatus.VARIANCE_DETECTED).length,
      results,
    };
  }

  private async computeReconciliationChecks(
    organizationId: string,
    domain: AnalyticsDomainCode,
  ): Promise<Array<{ metricKey: string; transactionalValue: number; analyticalValue: number }>> {
    const domainEnum = domain as AnalyticsDomain;
    const sumAnalytical = async (metricKey: string, valueType?: AnalyticsValueType) => {
      const agg = await this.prisma.analyticsDailyMetric.aggregate({
        where: {
          organizationId,
          domain: domainEnum,
          metricKey,
          ...(valueType ? { valueType } : {}),
        },
        _sum: { numericValue: true },
      });
      return toNumber(agg._sum.numericValue);
    };

    if (domain === 'COMMERCIAL') {
      const agg = await this.prisma.salesOrder.aggregate({
        where: {
          organizationId,
          status: {
            in: [
              SalesOrderStatus.APPROVED,
              SalesOrderStatus.CONFIRMED,
              SalesOrderStatus.IN_FULFILLMENT,
              SalesOrderStatus.COMPLETED,
            ],
          },
        },
        _sum: { totalAmount: true },
      });
      return [
        {
          metricKey: 'sales_revenue',
          transactionalValue: toNumber(agg._sum.totalAmount),
          analyticalValue: await sumAnalytical('sales_revenue', AnalyticsValueType.REALIZED),
        },
      ];
    }

    if (domain === 'CRM') {
      const agg = await this.prisma.crmOpportunity.aggregate({
        where: { organizationId, status: CrmOpportunityStatus.WON },
        _sum: { amount: true },
      });
      return [
        {
          metricKey: 'crm_won_amount',
          transactionalValue: toNumber(agg._sum.amount),
          analyticalValue: await sumAnalytical('crm_won_amount', AnalyticsValueType.REALIZED),
        },
      ];
    }

    if (domain === 'FINANCE') {
      const [ap, ar] = await Promise.all([
        this.prisma.payable.aggregate({
          where: { organizationId, status: { not: PayableStatus.CANCELLED }, openAmount: { gt: 0 } },
          _sum: { openAmount: true },
        }),
        this.prisma.receivable.aggregate({
          where: { organizationId, status: { not: ReceivableStatus.CANCELLED }, openAmount: { gt: 0 } },
          _sum: { openAmount: true },
        }),
      ]);
      return [
        {
          metricKey: 'payables_open',
          transactionalValue: toNumber(ap._sum.openAmount),
          analyticalValue: await sumAnalytical('payables_open', AnalyticsValueType.FORECAST),
        },
        {
          metricKey: 'receivables_open',
          transactionalValue: toNumber(ar._sum.openAmount),
          analyticalValue: await sumAnalytical('receivables_open', AnalyticsValueType.FORECAST),
        },
      ];
    }

    if (domain === 'ACCOUNTING') {
      const agg = await this.prisma.accountingEntry.aggregate({
        where: { organizationId, status: AccountingEntryStatus.POSTED },
        _sum: { totalDebit: true },
      });
      return [
        {
          metricKey: 'accounting_posted_debit',
          transactionalValue: toNumber(agg._sum.totalDebit),
          analyticalValue: await sumAnalytical('accounting_posted_debit', AnalyticsValueType.REALIZED),
        },
      ];
    }

    if (domain === 'INVENTORY') {
      const agg = await this.prisma.stockBalance.aggregate({
        where: { organizationId },
        _sum: { onHand: true },
      });
      return [
        {
          metricKey: 'inventory_on_hand_qty',
          transactionalValue: toNumber(agg._sum.onHand),
          analyticalValue: await sumAnalytical('inventory_on_hand_qty', AnalyticsValueType.REALIZED),
        },
      ];
    }

    if (domain === 'PURCHASING') {
      const agg = await this.prisma.purchaseOrder.aggregate({
        where: {
          organizationId,
          status: { in: [PurchaseOrderStatus.RECEIVED, PurchaseOrderStatus.PARTIALLY_RECEIVED] },
        },
        _sum: { totalAmount: true },
      });
      return [
        {
          metricKey: 'purchasing_realized_amount',
          transactionalValue: toNumber(agg._sum.totalAmount),
          analyticalValue: await sumAnalytical('purchasing_realized_amount', AnalyticsValueType.REALIZED),
        },
      ];
    }

    if (domain === 'PRODUCTION') {
      const agg = await this.prisma.productionOrder.aggregate({
        where: { organizationId, status: { not: ProductionOrderStatus.CANCELLED } },
        _sum: { qtyProduced: true },
      });
      return [
        {
          metricKey: 'production_qty_produced',
          transactionalValue: toNumber(agg._sum.qtyProduced),
          analyticalValue: await sumAnalytical('production_qty_produced', AnalyticsValueType.REALIZED),
        },
      ];
    }

    if (domain === 'LOGISTICS') {
      const count = await this.prisma.logisticsLoad.count({
        where: { organizationId, status: LoadStatus.DELIVERED },
      });
      return [
        {
          metricKey: 'logistics_deliveries_completed',
          transactionalValue: count,
          analyticalValue: await sumAnalytical('logistics_deliveries_completed', AnalyticsValueType.REALIZED),
        },
      ];
    }

    if (domain === 'PROJECTS') {
      const agg = await this.prisma.projectTimesheet.aggregate({
        where: { organizationId, status: ProjectTimesheetStatus.APPROVED },
        _sum: { hours: true },
      });
      return [
        {
          metricKey: 'projects_approved_hours',
          transactionalValue: toNumber(agg._sum.hours),
          analyticalValue: await sumAnalytical('projects_approved_hours', AnalyticsValueType.REALIZED),
        },
      ];
    }

    if (domain === 'CONTRACTS') {
      const agg = await this.prisma.contract.aggregate({
        where: {
          organizationId,
          deletedAt: null,
          status: { in: [ContractStatus.ACTIVE, ContractStatus.APPROVED, ContractStatus.RENEWED] },
        },
        _sum: { totalValue: true },
      });
      return [
        {
          metricKey: 'contracts_active_value',
          transactionalValue: toNumber(agg._sum.totalValue),
          analyticalValue: await sumAnalytical('contracts_active_value', AnalyticsValueType.REALIZED),
        },
      ];
    }

    if (domain === 'HR') {
      const count = await this.prisma.hrEmployee.count({
        where: {
          organizationId,
          deletedAt: null,
          employmentStatus: { in: [HrEmploymentStatus.ACTIVE, HrEmploymentStatus.ON_LEAVE] },
        },
      });
      return [
        {
          metricKey: 'hr_active_headcount',
          transactionalValue: count,
          analyticalValue: await sumAnalytical('hr_active_headcount', AnalyticsValueType.REALIZED),
        },
      ];
    }

    // FISCAL
    const agg = await this.prisma.fiscalDocument.aggregate({
      where: {
        organizationId,
        status: { notIn: [FiscalDocumentStatus.CANCELLED, FiscalDocumentStatus.VOIDED_INUTILIZED] },
      },
      _sum: { totalDocument: true },
    });
    return [
      {
        metricKey: 'fiscal_documents_total',
        transactionalValue: toNumber(agg._sum.totalDocument),
        analyticalValue: await sumAnalytical('fiscal_documents_total'),
      },
    ];
  }
}
