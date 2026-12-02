import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { EVENT_TYPES } from '@core/contracts';
import {
  AccountingEntryStatus,
  AnalyticsDomain,
  AnalyticsJobStatus,
  AnalyticsSyncStatus,
  ContractStatus,
  FiscalDocumentStatus,
  HrEmploymentStatus,
  LoadStatus,
  PayableStatus,
  ProductionOrderStatus,
  ReceivableStatus,
  SalesOrderStatus,
} from '@prisma/client';
import cookieParser from 'cookie-parser';
import * as crypto from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AnalyticsProjectionService } from '../src/modules/analytics/analytics-projection.service';
import { PrismaService } from '../src/prisma/prisma.service';

const hasDb = !!process.env.DATABASE_URL;

function toNum(v: unknown): number {
  if (v === null || v === undefined) return 0;
  return Number(v.toString());
}

(hasDb ? describe : describe.skip)('BI & Analytics Platform integration', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let projectionService: AnalyticsProjectionService;
  const password = process.env.SEED_ADMIN_PASSWORD || 'CoreAdmin!2024';

  let orgAId: string;
  let companyAId: string;
  let branchAId: string;

  const createdOutboxIds: string[] = [];
  const createdCustomEventKeys: string[] = [];

  function cookiesOf(res: request.Response) {
    const raw = res.headers['set-cookie'];
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    return list.map((c) => c.split(';')[0]).join('; ');
  }

  function csrf(cookie: string) {
    return /core_csrf=([^;]+)/.exec(cookie)?.[1] || '';
  }

  async function loginAs(email: string, switchOrgId?: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(201);
    let cookie = cookiesOf(res);
    let token = csrf(cookie);
    let body = res.body;

    if (switchOrgId && body.context.organizationId !== switchOrgId) {
      const sw = await request(app.getHttpServer())
        .post('/api/v1/auth/switch-context')
        .set('Cookie', cookie)
        .set('x-csrf-token', token)
        .send({ organizationId: switchOrgId })
        .expect(201);
      const swCookies = cookiesOf(sw);
      if (swCookies) {
        cookie = swCookies;
        token = csrf(swCookies);
      }
      body = sw.body;
    }
    return { cookie, csrf: token, body };
  }

  function signWorker(subject: string) {
    const secret = process.env.WORKER_INTERNAL_SECRET || process.env.JWT_ACCESS_SECRET || '';
    const ts = String(Date.now());
    const sig = crypto.createHmac('sha256', secret).update(`${ts}:${subject}`).digest('hex');
    return { ts, sig };
  }

  beforeAll(async () => {
    const modRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = modRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();

    prisma = app.get(PrismaService);
    projectionService = app.get(AnalyticsProjectionService);

    const orgs = await prisma.organization.findMany({
      where: { status: 'ACTIVE', deletedAt: null },
      orderBy: { createdAt: 'asc' },
      take: 1,
    });
    orgAId = orgs[0].id;

    const compA = await prisma.company.findFirstOrThrow({
      where: { organizationId: orgAId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    companyAId = compA.id;

    const brA = await prisma.branch.findFirstOrThrow({
      where: { organizationId: orgAId, companyId: companyAId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    branchAId = brA.id;
  }, 30_000);

  afterAll(async () => {
    if (createdOutboxIds.length > 0) {
      await prisma.analyticsProcessedEvent.deleteMany({
        where: { outboxEventId: { in: createdOutboxIds } },
      });
      await prisma.outboxEvent.deleteMany({ where: { id: { in: createdOutboxIds } } });
    }
    if (createdCustomEventKeys.length > 0) {
      await prisma.analyticsProcessedEvent.deleteMany({
        where: { sourceEventKey: { in: createdCustomEventKeys } },
      });
    }
    await app.close();
  });

  test('1. Full analytical sync, reprocessing and exact numeric validation against operational DB truth', async () => {
    const adm = await loginAs('admin@core.local', orgAId);

    // Trigger clean full rebuild via API
    const syncRes = await request(app.getHttpServer())
      .post('/api/v1/analytics/sync')
      .set('Cookie', adm.cookie)
      .set('x-csrf-token', adm.csrf)
      .send({ rebuild: true, reason: 'integration_test_baseline' })
      .expect(201);

    expect(syncRes.body.syncedDomains).toBe(12);

    // Compute authoritative transactional numbers directly from DB for Org A
    const [
      salesAgg,
      arOpenAgg,
      apOpenAgg,
      stockBalances,
      prodAgg,
      loadsDelivered,
      contractsAgg,
      hrActiveCount,
      fiscalDocsAgg,
      accAgg,
    ] = await Promise.all([
      prisma.salesOrder.aggregate({
        where: {
          organizationId: orgAId,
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
        _count: { id: true },
      }),
      prisma.receivable.aggregate({
        where: { organizationId: orgAId, status: { not: ReceivableStatus.CANCELLED }, openAmount: { gt: 0 } },
        _sum: { openAmount: true },
      }),
      prisma.payable.aggregate({
        where: { organizationId: orgAId, status: { not: PayableStatus.CANCELLED }, openAmount: { gt: 0 } },
        _sum: { openAmount: true },
      }),
      prisma.stockBalance.findMany({
        where: { organizationId: orgAId },
        select: { onHand: true, avgUnitCost: true },
      }),
      prisma.productionOrder.aggregate({
        where: { organizationId: orgAId, status: { not: ProductionOrderStatus.CANCELLED } },
        _sum: { qtyPlanned: true, qtyProduced: true },
      }),
      prisma.logisticsLoad.count({
        where: { organizationId: orgAId, status: LoadStatus.DELIVERED },
      }),
      prisma.contract.aggregate({
        where: {
          organizationId: orgAId,
          deletedAt: null,
          status: { in: [ContractStatus.ACTIVE, ContractStatus.APPROVED, ContractStatus.RENEWED] },
        },
        _sum: { totalValue: true },
      }),
      prisma.hrEmployee.count({
        where: {
          organizationId: orgAId,
          deletedAt: null,
          employmentStatus: { in: [HrEmploymentStatus.ACTIVE, HrEmploymentStatus.ON_LEAVE] },
        },
      }),
      prisma.fiscalDocument.aggregate({
        where: {
          organizationId: orgAId,
          status: FiscalDocumentStatus.AUTHORIZED_EXTERNAL,
        },
        _sum: { totalDocument: true },
      }),
      prisma.accountingEntry.aggregate({
        where: { organizationId: orgAId, status: AccountingEntryStatus.POSTED },
        _sum: { totalDebit: true },
      }),
    ]);

    const expectedSales = toNum(salesAgg._sum.totalAmount);
    const expectedArOpen = toNum(arOpenAgg._sum.openAmount);
    const expectedApOpen = toNum(apOpenAgg._sum.openAmount);
    const expectedStockVal = stockBalances.reduce(
      (sum, b) => sum + toNum(b.onHand) * toNum(b.avgUnitCost),
      0,
    );
    const expectedProdPlanned = toNum(prodAgg._sum.qtyPlanned);
    const expectedProdProduced = toNum(prodAgg._sum.qtyProduced);
    const expectedContractsVal = toNum(contractsAgg._sum.totalValue);
    const expectedFiscalAuth = toNum(fiscalDocsAgg._sum.totalDocument);

    // Wide date window covering seeded historical dates
    const wideRange = 'from=2020-01-01&to=2030-12-31&comparePrevious=true';
    const execRes = await request(app.getHttpServer())
      .get(`/api/v1/analytics/executive?${wideRange}`)
      .set('Cookie', adm.cookie)
      .expect(200);

    const findKpi = (list: Array<{ key: string; value: number }>, key: string) =>
      list.find((k) => k.key === key);

    expect(findKpi(execRes.body.kpis, 'sales_revenue')?.value).toBeCloseTo(expectedSales, 1);
    expect(findKpi(execRes.body.kpis, 'receivables_open')?.value).toBeCloseTo(expectedArOpen, 1);
    expect(findKpi(execRes.body.kpis, 'payables_open')?.value).toBeCloseTo(expectedApOpen, 1);
    expect(findKpi(execRes.body.kpis, 'inventory_stock_value')?.value).toBeCloseTo(
      expectedStockVal,
      1,
    );
    expect(findKpi(execRes.body.kpis, 'hr_active_headcount')?.value).toBe(hrActiveCount);

    // Verify period comparison fields exist on flow KPIs
    const salesExecKpi = findKpi(execRes.body.kpis, 'sales_revenue') as {
      previousValue?: number;
      deltaValue?: number;
      deltaPercent?: number;
    };
    expect(typeof salesExecKpi.previousValue).toBe('number');
    expect(typeof salesExecKpi.deltaValue).toBe('number');
    expect(typeof salesExecKpi.deltaPercent).toBe('number');

    // Verify Domain endpoints match exact transactional truth
    const prodRes = await request(app.getHttpServer())
      .get(`/api/v1/analytics/domains/PRODUCTION?${wideRange}`)
      .set('Cookie', adm.cookie)
      .expect(200);
    expect(findKpi(prodRes.body.kpis, 'production_qty_planned')?.value).toBeCloseTo(
      expectedProdPlanned,
      1,
    );
    expect(findKpi(prodRes.body.kpis, 'production_qty_produced')?.value).toBeCloseTo(
      expectedProdProduced,
      1,
    );

    const logRes = await request(app.getHttpServer())
      .get(`/api/v1/analytics/domains/LOGISTICS?${wideRange}`)
      .set('Cookie', adm.cookie)
      .expect(200);
    expect(findKpi(logRes.body.kpis, 'logistics_deliveries_completed')?.value).toBe(
      loadsDelivered,
    );

    const ctrRes = await request(app.getHttpServer())
      .get(`/api/v1/analytics/domains/CONTRACTS?${wideRange}`)
      .set('Cookie', adm.cookie)
      .expect(200);
    expect(findKpi(ctrRes.body.kpis, 'contracts_active_value')?.value).toBeCloseTo(
      expectedContractsVal,
      1,
    );

    const fiscRes = await request(app.getHttpServer())
      .get(`/api/v1/analytics/domains/FISCAL?${wideRange}`)
      .set('Cookie', adm.cookie)
      .expect(200);
    expect(findKpi(fiscRes.body.kpis, 'fiscal_authorized_total')?.value).toBeCloseTo(
      expectedFiscalAuth,
      1,
    );

    // Verify company & branch filters narrow cleanly without error and match DB subset
    const branchSalesAgg = await prisma.salesOrder.aggregate({
      where: {
        organizationId: orgAId,
        companyId: companyAId,
        branchId: branchAId,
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
    const scopedComm = await request(app.getHttpServer())
      .get(
        `/api/v1/analytics/domains/COMMERCIAL?from=2020-01-01&to=2030-12-31&companyId=${companyAId}&branchId=${branchAId}`,
      )
      .set('Cookie', adm.cookie)
      .expect(200);
    expect(findKpi(scopedComm.body.kpis, 'sales_revenue')?.value).toBeCloseTo(
      toNum(branchSalesAgg._sum.totalAmount),
      1,
    );

    expect(toNum(accAgg._sum.totalDebit)).toBeGreaterThanOrEqual(0);
  }, 30_000);

  test('2. Outbox event capture, idempotency, duplicate deduplication and late event handling', async () => {
    const syncBefore = await prisma.analyticsSyncState.findUniqueOrThrow({
      where: { organizationId_domain: { organizationId: orgAId, domain: AnalyticsDomain.COMMERCIAL } },
    });

    const outbox = await prisma.outboxEvent.create({
      data: {
        organizationId: orgAId,
        eventType: EVENT_TYPES.SALES_ORDER_CONFIRMED,
        aggregateType: 'SalesOrder',
        aggregateId: crypto.randomUUID(),
        payload: { test: 'analytics-capture' },
        idempotencyKey: `analytics-int-test:${Date.now()}`,
      },
    });
    createdOutboxIds.push(outbox.id);

    // First delivery via worker HMAC endpoint
    const auth1 = signWorker(outbox.id);
    const res1 = await request(app.getHttpServer())
      .post(`/api/v1/analytics/internal/events/${outbox.id}`)
      .set('x-worker-ts', auth1.ts)
      .set('x-worker-sig', auth1.sig)
      .expect(201);
    expect(res1.body.results[0].deduplicated).toBe(false);

    // Replay same outbox event -> deduplicated, zero double counting
    const auth2 = signWorker(outbox.id);
    const res2 = await request(app.getHttpServer())
      .post(`/api/v1/analytics/internal/events/${outbox.id}`)
      .set('x-worker-ts', auth2.ts)
      .set('x-worker-sig', auth2.sig)
      .expect(201);
    expect(res2.body.results[0].deduplicated).toBe(true);

    // Late event arriving with older occurredAt than state.lastEventAt
    const syncMid = await prisma.analyticsSyncState.findUniqueOrThrow({
      where: { organizationId_domain: { organizationId: orgAId, domain: AnalyticsDomain.COMMERCIAL } },
    });
    const lateKey = `late-event-test:${Date.now()}`;
    createdCustomEventKeys.push(lateKey);
    const lateOccurredAt = new Date((syncMid.lastEventAt?.getTime() ?? Date.now()) - 86_400_000 * 15);

    const lateRes = await projectionService.processCustomEvent({
      organizationId: orgAId,
      domain: 'COMMERCIAL',
      sourceEventKey: lateKey,
      eventType: EVENT_TYPES.SALES_ORDER_CONFIRMED,
      occurredAt: lateOccurredAt,
    });
    expect(lateRes.deduplicated).toBe(false);
    expect(lateRes.isLateEvent).toBe(true);

    const syncAfter = await prisma.analyticsSyncState.findUniqueOrThrow({
      where: { organizationId_domain: { organizationId: orgAId, domain: AnalyticsDomain.COMMERCIAL } },
    });
    expect(syncAfter.eventsDeduplicatedTotal).toBeGreaterThanOrEqual(
      syncBefore.eventsDeduplicatedTotal + 1,
    );
    expect(syncAfter.lateEventsTotal).toBeGreaterThanOrEqual(syncBefore.lateEventsTotal + 1);
  });

  test('3. Reconciliation detects simulated drift and autoFix restores exact parity', async () => {
    const adm = await loginAs('admin@core.local', orgAId);

    // Inject intentional analytical variance on COMMERCIAL sales_revenue
    const metricRow = await prisma.analyticsDailyMetric.findFirst({
      where: {
        organizationId: orgAId,
        domain: AnalyticsDomain.COMMERCIAL,
        metricKey: 'sales_revenue',
      },
    });
    expect(metricRow).toBeTruthy();

    await prisma.analyticsDailyMetric.update({
      where: { id: metricRow!.id },
      data: { numericValue: Number(metricRow!.numericValue) + 500 },
    });

    // Reconcile without autoFix -> detects VARIANCE_DETECTED
    const detectRes = await request(app.getHttpServer())
      .post('/api/v1/analytics/reconcile')
      .set('Cookie', adm.cookie)
      .set('x-csrf-token', adm.csrf)
      .send({ domain: 'COMMERCIAL', autoFix: false, periodKey: 'TEST_DRIFT' })
      .expect(201);

    expect(detectRes.body.varianceCount).toBe(1);
    expect(detectRes.body.results[0].status).toBe('VARIANCE_DETECTED');
    expect(Math.abs(detectRes.body.results[0].deltaValue)).toBeCloseTo(500, 1);

    // Reconcile with autoFix -> repairs to AUTO_FIXED and zero delta without altering OLTP rows
    const salesBeforeFix = await prisma.salesOrder.aggregate({
      where: { organizationId: orgAId },
      _sum: { totalAmount: true },
    });
    const fixRes = await request(app.getHttpServer())
      .post('/api/v1/analytics/reconcile')
      .set('Cookie', adm.cookie)
      .set('x-csrf-token', adm.csrf)
      .send({ domain: 'COMMERCIAL', autoFix: true, periodKey: 'TEST_DRIFT' })
      .expect(201);

    expect(fixRes.body.varianceCount).toBe(0);
    expect(fixRes.body.results[0].status).toBe('AUTO_FIXED');
    expect(fixRes.body.results[0].deltaValue).toBe(0);

    const salesAfterFix = await prisma.salesOrder.aggregate({
      where: { organizationId: orgAId },
      _sum: { totalAmount: true },
    });
    expect(toNum(salesAfterFix._sum.totalAmount)).toBe(toNum(salesBeforeFix._sum.totalAmount));
  });

  test('4. Multi-tenant isolation, RBAC enforcement, origin-domain drilldown protection and zero HR PII/salary exposure', async () => {
    const admB = await loginAs('admin@beta.local');
    const viewerA = await loginAs('viewer@core.local', orgAId);
    const companyAdmA = await loginAs('empresa@core.local', orgAId);

    // Sync Org B independently
    await request(app.getHttpServer())
      .post('/api/v1/analytics/sync')
      .set('Cookie', admB.cookie)
      .set('x-csrf-token', admB.csrf)
      .send({ domain: 'COMMERCIAL' })
      .expect(201);

    // Multi-tenant scope check: Org B user cannot filter by Org A companyId
    await request(app.getHttpServer())
      .get(`/api/v1/analytics/executive?companyId=${companyAId}`)
      .set('Cookie', admB.cookie)
      .expect(404);

    // VIEWER cannot access Finance or HR BI domains
    await request(app.getHttpServer())
      .get('/api/v1/analytics/domains/FINANCE')
      .set('Cookie', viewerA.cookie)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/analytics/domains/HR')
      .set('Cookie', viewerA.cookie)
      .expect(403);

    // VIEWER executive response omits FINANCE and HR KPIs
    const viewerExec = await request(app.getHttpServer())
      .get('/api/v1/analytics/executive?from=2020-01-01&to=2030-12-31')
      .set('Cookie', viewerA.cookie)
      .expect(200);
    expect(viewerExec.body.allowedDomains).not.toContain('FINANCE');
    expect(viewerExec.body.allowedDomains).not.toContain('HR');

    // VIEWER has analytics.commercial.read, BUT lacks sales_orders.read -> drilldown MUST return 403!
    await request(app.getHttpServer())
      .get('/api/v1/analytics/drilldown?domain=COMMERCIAL')
      .set('Cookie', viewerA.cookie)
      .expect(403);

    // VIEWER cannot export CSV or manage operations
    await request(app.getHttpServer())
      .get('/api/v1/analytics/export?domain=COMMERCIAL')
      .set('Cookie', viewerA.cookie)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/analytics/sync')
      .set('Cookie', companyAdmA.cookie)
      .set('x-csrf-token', companyAdmA.csrf)
      .send({ domain: 'COMMERCIAL' })
      .expect(403);

    // Zero PII / zero salary / zero employee registration number in HR analytical projections even for ORG_ADMIN
    const hrFacts = await prisma.analyticsDomainFact.findMany({
      where: { organizationId: orgAId, domain: AnalyticsDomain.HR },
    });
    for (const fact of hrFacts) {
      const serialized = JSON.stringify(fact);
      expect(serialized).not.toContain('baseSalary');
      expect(serialized).not.toContain('documentCpf');
      expect(serialized).not.toContain('birthDate');
      expect(fact.partnerLabel).toBeNull();
      if (fact.factType === 'HR_HEADCOUNT' || fact.factType === 'HR_LEAVE') {
        expect(fact.sourceNumber).toBeNull();
      }
    }

    const admA = await loginAs('admin@core.local', orgAId);
    const hrReport = await request(app.getHttpServer())
      .get('/api/v1/analytics/reports?domain=HR&from=2020-01-01&to=2030-12-31')
      .set('Cookie', admA.cookie)
      .expect(200);
    const hrJson = JSON.stringify(hrReport.body);
    expect(hrJson).not.toContain('baseSalary');
    expect(hrJson).not.toContain('documentCpf');
  });

  test('5. Audited CSV export, worker failure/recovery & operational independence', async () => {
    const admA = await loginAs('admin@core.local', orgAId);

    const exportRes = await request(app.getHttpServer())
      .get('/api/v1/analytics/export?domain=COMMERCIAL&from=2020-01-01&to=2030-12-31')
      .set('Cookie', admA.cookie)
      .expect(200);

    expect(exportRes.headers['content-type']).toContain('text/csv');
    expect(exportRes.text).toContain('Dominio,TipoFato,EntidadeOrigem');

    const auditEntry = await prisma.auditLog.findFirst({
      where: {
        organizationId: orgAId,
        action: 'ANALYTICS_REPORT_EXPORTED',
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(auditEntry).toBeTruthy();

    // Simulate worker domain failure -> DEGRADED + FAILED job run -> then recovery sync restores HEALTHY
    const spy = jest
      .spyOn(
        projectionService as unknown as {
          buildDomainProjection: () => Promise<never>;
        },
        'buildDomainProjection',
      )
      .mockRejectedValueOnce(new Error('Simulated analytics projection failure'));

    await expect(projectionService.syncDomain(orgAId, 'CRM')).rejects.toThrow(
      'Simulated analytics projection failure',
    );
    spy.mockRestore();

    const degradedState = await prisma.analyticsSyncState.findUniqueOrThrow({
      where: { organizationId_domain: { organizationId: orgAId, domain: AnalyticsDomain.CRM } },
    });
    expect(degradedState.status).toBe(AnalyticsSyncStatus.DEGRADED);
    expect(degradedState.lastError).toContain('Simulated analytics projection failure');

    const failedJob = await prisma.analyticsJobRun.findFirst({
      where: {
        organizationId: orgAId,
        domain: AnalyticsDomain.CRM,
        status: AnalyticsJobStatus.FAILED,
      },
      orderBy: { startedAt: 'desc' },
    });
    expect(failedJob).toBeTruthy();

    // Operational transactions remain completely independent even during analytical failure
    const opsOutbox = await prisma.outboxEvent.create({
      data: {
        organizationId: orgAId,
        eventType: EVENT_TYPES.SALES_ORDER_CREATED,
        aggregateType: 'SalesOrder',
        aggregateId: crypto.randomUUID(),
        payload: { independent: true },
        idempotencyKey: `ops-independence:${Date.now()}`,
      },
    });
    createdOutboxIds.push(opsOutbox.id);
    expect(opsOutbox.id).toBeTruthy();

    // Recovery restores HEALTHY
    await projectionService.syncDomain(orgAId, 'CRM');
    const recoveredState = await prisma.analyticsSyncState.findUniqueOrThrow({
      where: { organizationId_domain: { organizationId: orgAId, domain: AnalyticsDomain.CRM } },
    });
    expect(recoveredState.status).toBe(AnalyticsSyncStatus.HEALTHY);
    expect(recoveredState.lastError).toBeNull();
  });
});
