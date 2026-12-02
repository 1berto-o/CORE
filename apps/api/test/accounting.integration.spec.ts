import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { EVENT_TYPES } from '@core/contracts';
import cookieParser from 'cookie-parser';
import * as crypto from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AccountingIntegrationService } from '../src/modules/accounting/accounting-integration.service';
import { FinanceRecognitionService } from '../src/modules/finance/finance-recognition.service';
import { PrismaService } from '../src/prisma/prisma.service';

const hasDb = !!process.env.DATABASE_URL;

(hasDb ? describe : describe.skip)('Accounting & General Ledger integration (10 scenarios + security + concurrency)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let recognition: FinanceRecognitionService;
  let integrationSvc: AccountingIntegrationService;
  const password = 'CoreAdmin!2024';

  // Isolated clean company in orgA so Trial Balance / DRE / BS / Closing assertions are 100% exact
  let orgAId: string;
  let orgBId: string;
  let companyA1Id: string;
  let companyA2Id: string;
  let testCompanyId: string;
  let testBranchId: string;
  let testChartId: string;
  let fy2026Id: string;
  let fy2027Id: string;
  let testCostCenterId: string;
  let testWhId: string;
  let testLocId: string;
  let testBankId: string;
  let testPartnerId: string;
  let testItemId: string;
  const accByCode = new Map<string, string>();
  const journalByCode = new Map<string, string>();
  const periods2026: Array<{ id: string; code: string }> = [];

  function cookiesOf(res: request.Response) {
    const raw = res.headers['set-cookie'];
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    return list.map((c) => c.split(';')[0]).join('; ');
  }

  function csrf(cookie: string) {
    return /core_csrf=([^;]+)/.exec(cookie)?.[1] || '';
  }

  async function login(email = 'admin@core.local', switchCompanyId?: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(201);
    let cookie = cookiesOf(res);
    let token = csrf(cookie);
    let body = res.body;

    if (switchCompanyId) {
      const sw = await request(app.getHttpServer())
        .post('/api/v1/auth/switch-context')
        .set('Cookie', cookie)
        .set('x-csrf-token', token)
        .send({ organizationId: body.context.organizationId, companyId: switchCompanyId })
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

  function signWorker(outboxEventId: string) {
    const ts = String(Date.now());
    const secret = process.env.JWT_ACCESS_SECRET!;
    const sig = crypto.createHmac('sha256', secret).update(`${ts}:${outboxEventId}`).digest('hex');
    return { ts, sig };
  }

  async function processOutboxForAggregate(aggregateId: string, eventType: string) {
    const evt = await prisma.outboxEvent.findFirst({
      where: { aggregateId, eventType },
      orderBy: { createdAt: 'desc' },
    });
    expect(evt).toBeTruthy();
    return integrationSvc.processOutboxEvent(evt!.id, null);
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();

    prisma = app.get(PrismaService);
    recognition = app.get(FinanceRecognitionService);
    integrationSvc = app.get(AccountingIntegrationService);
    await prisma.$queryRaw`SELECT 1`;

    // Resolve seeded orgs and companies
    const orgA = await prisma.organization.findFirstOrThrow({ where: { slug: 'acme-demo' } });
    const orgB = await prisma.organization.findFirstOrThrow({ where: { slug: 'beta-isolada' } });
    orgAId = orgA.id;
    orgBId = orgB.id;

    const companiesA = await prisma.company.findMany({
      where: { organizationId: orgAId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    companyA1Id = companiesA[0].id;
    companyA2Id = companiesA[1].id;

    // Create a clean dedicated test company inside orgA for exact numerical accounting scenarios
    const adminUser = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@core.local' } });
    const suffix = String(Date.now()).slice(-6);

    const co = await prisma.company.create({
      data: {
        organizationId: orgAId,
        document: `99.${suffix.slice(0, 3)}.${suffix.slice(3)}/0001-99`,
        legalName: `Contabilidade Test S/A ${suffix}`,
        tradeName: `ContabTest ${suffix}`,
        email: 'contabtest@core.local',
      },
    });
    testCompanyId = co.id;

    const br = await prisma.branch.create({
      data: {
        organizationId: orgAId,
        companyId: testCompanyId,
        code: `FIL-${suffix}`,
        name: 'Matriz Contab Test',
      },
    });
    testBranchId = br.id;

    const cc = await prisma.costCenter.create({
      data: {
        organizationId: orgAId,
        companyId: testCompanyId,
        code: `CC-${suffix}`,
        name: 'Centro Custo Contábil',
      },
    });
    testCostCenterId = cc.id;

    const wh = await prisma.warehouse.create({
      data: {
        organizationId: orgAId,
        companyId: testCompanyId,
        branchId: testBranchId,
        code: `WH-${suffix}`,
        name: 'Armazém Contab Test',
      },
    });
    testWhId = wh.id;

    const unit = await prisma.unitOfMeasure.findFirstOrThrow({ where: { organizationId: orgAId } });

    const loc = await prisma.warehouseLocation.create({
      data: {
        organizationId: orgAId,
        warehouseId: testWhId,
        code: 'GERAL',
        name: 'Locação Geral',
        kind: 'STORAGE',
      },
    });
    testLocId = loc.id;

    const bank = await prisma.financeAccount.create({
      data: {
        organizationId: orgAId,
        companyId: testCompanyId,
        code: `BCO-${suffix}`,
        name: 'Banco Contab Test',
        type: 'BANK',
        openingBalance: 1000,
        currentBalance: 1000,
      },
    });
    testBankId = bank.id;

    const partner = await prisma.businessPartner.create({
      data: {
        organizationId: orgAId,
        personType: 'ORGANIZATION',
        document: `88.${suffix.slice(0, 3)}.${suffix.slice(3)}/0001-11`,
        legalName: `Parceiro Contábil ${suffix}`,
        tradeName: `Parceiro ${suffix}`,
        isCustomer: true,
        isSupplier: true,
      },
    });
    testPartnerId = partner.id;

    const item = await prisma.catalogItem.create({
      data: {
        organizationId: orgAId,
        type: 'PRODUCT',
        code: `PROD-ACC-${suffix}`,
        name: 'Produto Teste Contábil',
        unitId: unit.id,
        referencePrice: 125,
        costPrice: 50,
        avgUnitCost: 50,
      },
    });
    testItemId = item.id;

    // Clone standard chart + create FY-2026 & FY-2027 + Journals + Posting Rules via API
    const admin = await login('admin@core.local', testCompanyId);
    const tplCharts = await request(app.getHttpServer())
      .get(`/api/v1/accounting/charts?companyId=${testCompanyId}`)
      .set('Cookie', admin.cookie)
      .expect(200);
    const tpl = (tplCharts.body as Array<{ id: string; isTemplate: boolean }>).find((c) => c.isTemplate);
    expect(tpl).toBeTruthy();

    const cloned = await request(app.getHttpServer())
      .post('/api/v1/accounting/charts/clone')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId: testCompanyId,
        sourceChartId: tpl!.id,
        code: `PC-TEST-${suffix}`,
        name: 'Plano Contábil Teste',
        isDefault: true,
      })
      .expect(201);
    testChartId = cloned.body.id;

    const accRes = await request(app.getHttpServer())
      .get(`/api/v1/accounting/charts/${testChartId}/accounts`)
      .set('Cookie', admin.cookie)
      .expect(200);
    for (const a of accRes.body as Array<{ id: string; code: string }>) {
      accByCode.set(a.code, a.id);
    }

    // Create FY-2026 & FY-2027
    const fy26 = await request(app.getHttpServer())
      .post('/api/v1/accounting/fiscal-years')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId: testCompanyId,
        code: 'FY-2026',
        name: 'Exercício 2026',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        generateMonthlyPeriods: true,
      })
      .expect(201);
    fy2026Id = fy26.body.id;
    for (const p of fy26.body.periods as Array<{ id: string; code: string }>) {
      periods2026.push({ id: p.id, code: p.code });
    }

    const fy27 = await request(app.getHttpServer())
      .post('/api/v1/accounting/fiscal-years')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId: testCompanyId,
        code: 'FY-2027',
        name: 'Exercício 2027',
        startDate: '2027-01-01',
        endDate: '2027-12-31',
        generateMonthlyPeriods: true,
      })
      .expect(201);
    fy2027Id = fy27.body.id;

    // Create journals
    for (const [code, name, journalType] of [
      ['DIARIO', 'Diário Geral', 'GENERAL'],
      ['FIN', 'Diário Financeiro', 'FINANCE'],
      ['COM', 'Diário Comercial', 'SALES'],
      ['EST', 'Diário Estoque', 'INVENTORY'],
      ['PRD', 'Diário Produção', 'PRODUCTION'],
      ['ENC', 'Diário Encerramento', 'CLOSING'],
    ]) {
      const j = await request(app.getHttpServer())
        .post('/api/v1/accounting/journals')
        .set('Cookie', admin.cookie)
        .set('x-csrf-token', admin.csrf)
        .send({ companyId: testCompanyId, code, name, journalType })
        .expect(201);
      journalByCode.set(code, j.body.id);
    }

    // Create posting rules on testCompany
    const ruleSpecs = [
      ['R-GR', 'Entrada GR', EVENT_TYPES.INVENTORY_STOCK_RECEIVED, 'GOODS_RECEIPT', 'EST', '1.1.04.001', '2.1.01.002'],
      ['R-AP-GR', 'AP GR', EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED, 'GOODS_RECEIPT', 'FIN', '2.1.01.002', '2.1.01.001'],
      ['R-AP-PAY', 'Pgto AP', EVENT_TYPES.FINANCE_PAYMENT_POSTED, 'PAYMENT', 'FIN', '2.1.01.001', '1.1.01.002'],
      ['R-AR-SHP', 'AR Receita', EVENT_TYPES.FINANCE_RECEIVABLE_RECOGNIZED, 'SHIPMENT', 'COM', '1.1.03.001', '3.1.01.001'],
      ['R-AR-REC', 'Rec AR', EVENT_TYPES.FINANCE_RECEIPT_POSTED, 'RECEIPT', 'FIN', '1.1.01.002', '1.1.03.001'],
      ['R-CMV', 'CMV Expedição', EVENT_TYPES.INVENTORY_STOCK_DISPATCHED, 'SHIPMENT', 'EST', '4.1.01.001', '1.1.04.001'],
      ['R-ADJ-POS', 'Ajuste Positivo', EVENT_TYPES.INVENTORY_STOCK_ADJUSTED, 'ADJUST_POS', 'EST', '1.1.04.001', '3.2.01.002'],
      ['R-PROD-ISS', 'Produção WIP', EVENT_TYPES.PRODUCTION_MATERIAL_ISSUED, 'ISSUE', 'PRD', '1.1.04.002', '1.1.04.001'],
      ['R-PROD-FG', 'Produção PA', EVENT_TYPES.PRODUCTION_FG_RECEIVED, 'FG_RECEIPT', 'PRD', '1.1.04.003', '1.1.04.002'],
      ['R-FIN-REV', 'Estorno Fin', EVENT_TYPES.FINANCE_REVERSAL_POSTED, 'FINANCE_REVERSAL', 'FIN', '1.1.01.002', '2.1.01.001'],
    ] as const;

    for (const [code, name, eventType, sourceDocType, journalCode, dCode, cCode] of ruleSpecs) {
      await request(app.getHttpServer())
        .post('/api/v1/accounting/posting-rules')
        .set('Cookie', admin.cookie)
        .set('x-csrf-token', admin.csrf)
        .send({
          companyId: testCompanyId,
          chartId: testChartId,
          journalId: journalByCode.get(journalCode),
          code,
          name,
          eventType,
          sourceDocType,
          debitAccountId: accByCode.get(dCode),
          creditAccountId: accByCode.get(cCode),
          memoTemplate: `${name} {{docNumber}}`,
          isActive: true,
        })
        .expect(201);
    }

    // Ensure adminUser id is referenced so ts doesn't complain
    expect(adminUser.id).toBeTruthy();
  }, 60000);

  afterAll(async () => {
    if (app) await app.close();
  });

  it('enforces auth, RBAC, worker HMAC, multi-tenant isolation, and multi-company scope', async () => {
    await request(app.getHttpServer()).get('/api/v1/accounting/dashboard').expect(401);

    const viewer = await login('viewer@core.local');
    await request(app.getHttpServer())
      .get('/api/v1/accounting/charts')
      .set('Cookie', viewer.cookie)
      .expect(403);

    const companyAdmin = await login('empresa@core.local');
    await request(app.getHttpServer())
      .get('/api/v1/accounting/entries')
      .set('Cookie', companyAdmin.cookie)
      .expect(403);

    // Invalid worker HMAC rejected with 401
    await request(app.getHttpServer())
      .post('/api/v1/accounting/internal/process-event/00000000-0000-0000-0000-000000000001')
      .set('x-worker-timestamp', String(Date.now()))
      .set('x-worker-signature', 'bad-sig')
      .expect(401);

    // Multi-tenant isolation: Beta admin cannot read testChartId or testCompanyId
    const beta = await login('admin@beta.local');
    await request(app.getHttpServer())
      .get(`/api/v1/accounting/charts/${testChartId}/accounts`)
      .set('Cookie', beta.cookie)
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/v1/accounting/entries?companyId=${testCompanyId}`)
      .set('Cookie', beta.cookie)
      .expect(403);

    // Multi-company isolation: create a user scoped ONLY to companyA1 with accounting.entries.read
    const acctRole = await prisma.role.create({
      data: {
        organizationId: orgAId,
        code: `ACCT_CO1_${Date.now()}`,
        name: 'Contador Empresa 1',
      },
    });
    const readPerm = await prisma.permission.findUniqueOrThrow({ where: { code: 'accounting.entries.read' } });
    await prisma.rolePermission.create({ data: { roleId: acctRole.id, permissionId: readPerm.id } });

    const adminAuth = await login('admin@core.local');
    const scopedEmail = `acct-co1-${Date.now()}@core.local`;
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', adminAuth.cookie)
      .set('x-csrf-token', adminAuth.csrf)
      .send({
        name: 'Contador Restrito Co1',
        email: scopedEmail,
        password,
        companyIds: [companyA1Id],
        roles: [{ roleId: acctRole.id, companyId: companyA1Id }],
      })
      .expect(201);

    const scoped = await login(scopedEmail);
    // Allowed on companyA1
    await request(app.getHttpServer())
      .get(`/api/v1/accounting/entries?companyId=${companyA1Id}`)
      .set('Cookie', scoped.cookie)
      .expect(200);
    // Blocked on companyA2
    await request(app.getHttpServer())
      .get(`/api/v1/accounting/entries?companyId=${companyA2Id}`)
      .set('Cookie', scoped.cookie)
      .expect(403);
    expect(orgBId).toBeTruthy();
  });

  it('validates chart anti-cycle, synthetic blocking, double-entry rejection, immutability, and concurrency', async () => {
    const admin = await login('admin@core.local', testCompanyId);

    const synthetic1 = accByCode.get('1')!;
    const synthetic11 = accByCode.get('1.1')!;
    const bankAcc = accByCode.get('1.1.01.002')!;
    const expAcc = accByCode.get('4.2.02.001')!;
    const diarioId = journalByCode.get('DIARIO')!;

    // 1. Cycle protection: setting root '1' parent to child '1.1' fails
    await request(app.getHttpServer())
      .patch(`/api/v1/accounting/accounts/${synthetic1}`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({ parentId: synthetic11 })
      .expect(400);

    // 2. Deleting account referenced by posting rule or entry fails
    await request(app.getHttpServer())
      .delete(`/api/v1/accounting/accounts/${bankAcc}`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .expect(409);

    // 3. Reject unbalanced draft posting
    const unbalancedDraft = await request(app.getHttpServer())
      .post('/api/v1/accounting/entries')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId: testCompanyId,
        journalId: diarioId,
        documentDate: '2026-12-02',
        competenceDate: '2026-12-02',
        memo: 'Teste desequilibrado',
        lines: [
          { accountId: expAcc, nature: 'DEBIT', amount: '100.00' },
          { accountId: bankAcc, nature: 'CREDIT', amount: '90.00' },
        ],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/accounting/entries/${unbalancedDraft.body.id}/post`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .expect(422);

    // 4. Reject synthetic account in entry
    await request(app.getHttpServer())
      .post('/api/v1/accounting/entries')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId: testCompanyId,
        journalId: diarioId,
        documentDate: '2026-12-02',
        competenceDate: '2026-12-02',
        memo: 'Conta sintética bloqueada',
        postImmediately: true,
        lines: [
          { accountId: synthetic1, nature: 'DEBIT', amount: '50.00' },
          { accountId: bankAcc, nature: 'CREDIT', amount: '50.00' },
        ],
      })
      .expect(400);

    // 5. Concurrent posting on same DRAFT: exactly 1 succeeds, 1 returns 409
    const draft = await request(app.getHttpServer())
      .post('/api/v1/accounting/entries')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId: testCompanyId,
        journalId: diarioId,
        documentDate: '2026-12-02',
        competenceDate: '2026-12-02',
        memo: 'Lançamento concorrente para estorno',
        lines: [
          { accountId: expAcc, nature: 'DEBIT', amount: '99.00', costCenterId: testCostCenterId },
          { accountId: bankAcc, nature: 'CREDIT', amount: '99.00' },
        ],
      })
      .expect(201);

    const [p1, p2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/accounting/entries/${draft.body.id}/post`)
        .set('Cookie', admin.cookie)
        .set('x-csrf-token', admin.csrf),
      request(app.getHttpServer())
        .post(`/api/v1/accounting/entries/${draft.body.id}/post`)
        .set('Cookie', admin.cookie)
        .set('x-csrf-token', admin.csrf),
    ]);
    const statuses = [p1.status, p2.status].sort();
    expect(statuses).toEqual([201, 409]);

    // 6. Immutability: cannot edit or delete POSTED entry
    await request(app.getHttpServer())
      .patch(`/api/v1/accounting/entries/${draft.body.id}`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({ memo: 'Alterar após contabilizado' })
      .expect(409);

    await request(app.getHttpServer())
      .delete(`/api/v1/accounting/entries/${draft.body.id}`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .expect(409);

    // 7. Scenario 6: Reversal creates inverse POSTED entry and blocks duplicate reversal
    const rev = await request(app.getHttpServer())
      .post(`/api/v1/accounting/entries/${draft.body.id}/reverse`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({ reason: 'Estorno de lançamento errado 99,00', reversalDate: '2026-12-02' })
      .expect(201);
    expect(rev.body.entryOrigin).toBe('REVERSAL');
    expect(rev.body.number).toMatch(/^EST-/);
    expect(Number(rev.body.totalDebit)).toBe(99);

    await request(app.getHttpServer())
      .post(`/api/v1/accounting/entries/${draft.body.id}/reverse`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({ reason: 'Estorno duplicado' })
      .expect(409);

    // Clean up unbalancedDraft (DRAFT can be deleted)
    await request(app.getHttpServer())
      .delete(`/api/v1/accounting/entries/${unbalancedDraft.body.id}`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .expect(200);
  });

  it('executes end-to-end operational integrations, all 10 accounting scenarios, closing, and reports', async () => {
    const admin = await login('admin@core.local', testCompanyId);
    const ts = Date.now();

    /* ── Scenario 1: Supplier Payable Recognition (Purchase -> GR 10 x R$ 50,00 = R$ 500,00) ── */
    const poRes = await request(app.getHttpServer())
      .post('/api/v1/purchase-orders')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId: testCompanyId,
        branchId: testBranchId,
        partnerId: testPartnerId,
        items: [{ catalogItemId: testItemId, quantity: 10, unitPrice: 50 }],
        idempotencyKey: `acc-po-${ts}`,
      })
      .expect(201);

    await request(app.getHttpServer()).post(`/api/v1/purchase-orders/${poRes.body.id}/submit`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).send({}).expect(201);
    await request(app.getHttpServer()).post(`/api/v1/purchase-orders/${poRes.body.id}/approve`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).send({}).expect(201);
    await request(app.getHttpServer()).post(`/api/v1/purchase-orders/${poRes.body.id}/send`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).send({}).expect(201);

    // Approved PO must NOT generate accounting entry!
    const poEntries = await prisma.accountingEntry.count({
      where: { companyId: testCompanyId, sourceDocId: poRes.body.id },
    });
    expect(poEntries).toBe(0);

    const grRes = await request(app.getHttpServer())
      .post('/api/v1/goods-receipts')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        purchaseOrderId: poRes.body.id,
        warehouseId: testWhId,
        items: [{ purchaseOrderItemId: poRes.body.items[0].id, locationId: testLocId, quantityReceived: 10 }],
        idempotencyKey: `acc-gr-${ts}`,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/goods-receipts/${grRes.body.id}/confirm`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({})
      .expect(201);

    // Process via internal worker HMAC endpoint for inventory.stock_received!
    const stockRecEvt = await prisma.outboxEvent.findFirstOrThrow({
      where: { aggregateId: grRes.body.id, eventType: EVENT_TYPES.INVENTORY_STOCK_RECEIVED },
    });
    const hmac = signWorker(stockRecEvt.id);
    const workerRes = await request(app.getHttpServer())
      .post(`/api/v1/accounting/internal/process-event/${stockRecEvt.id}`)
      .set('x-worker-timestamp', hmac.ts)
      .set('x-worker-signature', hmac.sig)
      .expect(201);
    expect(workerRes.body.status).toBe('PROCESSED');

    // Duplicate call is idempotent -> returns same entryId, no double posting!
    const workerDup = await request(app.getHttpServer())
      .post(`/api/v1/accounting/internal/process-event/${stockRecEvt.id}`)
      .set('x-worker-timestamp', hmac.ts)
      .set('x-worker-signature', hmac.sig)
      .expect(201);
    expect(workerDup.body.entryId).toBe(workerRes.body.entryId);

    await recognition.recognizePayableFromGoodsReceipt(grRes.body.id);
    await processOutboxForAggregate(grRes.body.id, EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED);

    const payable = await prisma.payable.findFirstOrThrow({ where: { goodsReceiptId: grRes.body.id } });
    expect(Number(payable.originalAmount)).toBe(500);

    /* ── Scenario 2: Partial Supplier Payment (R$ 200,00 principal + R$ 5,00 bank fee) ── */
    const payRes = await request(app.getHttpServer())
      .post('/api/v1/finance-settlements/payments')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId: testCompanyId,
        financeAccountId: testBankId,
        partnerId: testPartnerId,
        kind: 'PAYMENT',
        totalAmount: 200,
        feeAmount: 5,
        allocations: [{ payableId: payable.id, amount: 200 }],
        idempotencyKey: `acc-pay-${ts}`,
      })
      .expect(201);

    await processOutboxForAggregate(payRes.body.id, EVENT_TYPES.FINANCE_PAYMENT_POSTED);

    /* ── Scenarios 3 & 5a: Revenue Recognition & CMV Dispatch (4 units x R$ 125,00 = R$ 500,00, CMV = 4 x R$ 50,00 = R$ 200,00) ── */
    const soRes = await request(app.getHttpServer())
      .post('/api/v1/sales-orders')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId: testCompanyId,
        branchId: testBranchId,
        partnerId: testPartnerId,
        items: [{ catalogItemId: testItemId, quantity: 4, unitPrice: 125 }],
        idempotencyKey: `acc-so-${ts}`,
      })
      .expect(201);

    await request(app.getHttpServer()).post(`/api/v1/sales-orders/${soRes.body.id}/submit`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).expect(201);
    await request(app.getHttpServer()).post(`/api/v1/sales-orders/${soRes.body.id}/approve`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).expect(201);
    await request(app.getHttpServer()).post(`/api/v1/sales-orders/${soRes.body.id}/confirm`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).expect(201);

    const pickRes = await request(app.getHttpServer())
      .post('/api/v1/pick-lists')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({ salesOrderId: soRes.body.id, warehouseId: testWhId, idempotencyKey: `acc-pick-${ts}` })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/pick-lists/${pickRes.body.id}/complete`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({ items: [{ catalogItemId: testItemId, quantityPicked: 4 }] })
      .expect(201);

    const shipRes = await request(app.getHttpServer())
      .post('/api/v1/shipments')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        salesOrderId: soRes.body.id,
        pickListId: pickRes.body.id,
        warehouseId: testWhId,
        items: [{ catalogItemId: testItemId, quantity: 4 }],
        idempotencyKey: `acc-shp-${ts}`,
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/shipments/${shipRes.body.id}/confirm`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({})
      .expect(201);

    await recognition.recognizeReceivableFromShipment(shipRes.body.id);
    await processOutboxForAggregate(shipRes.body.id, EVENT_TYPES.INVENTORY_STOCK_DISPATCHED);
    await processOutboxForAggregate(shipRes.body.id, EVENT_TYPES.FINANCE_RECEIVABLE_RECOGNIZED);

    const receivable = await prisma.receivable.findFirstOrThrow({ where: { shipmentId: shipRes.body.id } });
    expect(Number(receivable.originalAmount)).toBe(500);

    /* ── Scenario 4: Partial Customer Receipt (R$ 350,00) ── */
    const recRes = await request(app.getHttpServer())
      .post('/api/v1/finance-settlements/receipts')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId: testCompanyId,
        financeAccountId: testBankId,
        partnerId: testPartnerId,
        kind: 'RECEIPT',
        totalAmount: 350,
        allocations: [{ receivableId: receivable.id, amount: 350 }],
        idempotencyKey: `acc-rec-${ts}`,
      })
      .expect(201);
    await processOutboxForAggregate(recRes.body.id, EVENT_TYPES.FINANCE_RECEIPT_POSTED);

    /* ── Manual Operating Expense with Cost Center (R$ 80,00) ── */
    await request(app.getHttpServer())
      .post('/api/v1/accounting/entries')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId: testCompanyId,
        journalId: journalByCode.get('DIARIO'),
        documentDate: '2026-12-02',
        competenceDate: '2026-12-02',
        memo: 'Despesa administrativa mensal',
        postImmediately: true,
        lines: [
          { accountId: accByCode.get('4.2.02.001'), nature: 'DEBIT', amount: '80.00', costCenterId: testCostCenterId },
          { accountId: accByCode.get('1.1.01.002'), nature: 'CREDIT', amount: '80.00' },
        ],
      })
      .expect(201);

    /* ── Scenario 5b & Recovery: Zero-Cost Guard + Missing Rule + Period Closed -> Reopen -> Reprocess ── */
    const unitForZero = await prisma.unitOfMeasure.findFirstOrThrow({ where: { organizationId: orgAId } });
    const zeroItem = await prisma.catalogItem.create({
      data: {
        organizationId: orgAId,
        type: 'PRODUCT',
        code: `ZERO-${ts}`,
        name: 'Item Sem Custo',
        unitId: unitForZero.id,
      },
    });
    const zeroMv2 = await prisma.stockMovement.create({
      data: {
        organizationId: orgAId,
        companyId: testCompanyId,
        warehouseId: testWhId,
        locationId: testLocId,
        catalogItemId: zeroItem.id,
        type: 'ADJUST_POS',
        quantity: 2,
        unitCost: 0,
        resultingOnHand: 2,
        resultingReserved: 0,
        resultingBlocked: 0,
        sourceDocType: 'TEST_ZERO',
        sourceDocId: crypto.randomUUID(),
        idempotencyKey: `zero-mv2-${ts}`,
      },
    });
    const zeroEvt = await prisma.outboxEvent.create({
      data: {
        organizationId: orgAId,
        eventType: EVENT_TYPES.INVENTORY_STOCK_ADJUSTED,
        aggregateType: 'stock_movement',
        aggregateId: zeroMv2.id,
        payload: {},
        idempotencyKey: `evt-zero-${ts}`,
      },
    });
    const zeroRes = await integrationSvc.processOutboxEvent(zeroEvt.id, null);
    expect(zeroRes.status).toBe('FAILED');
    expect((zeroRes as { errorCode?: string }).errorCode).toBe('ZERO_OR_MISSING_COST');
    // Ignore the zero-cost failure so period 2026-12 can close later
    await request(app.getHttpServer())
      .post(`/api/v1/accounting/integrations/${(zeroRes as { id: string }).id}/ignore`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({ reason: 'Item teste sem custo cadastrado' })
      .expect(201);

    /* ── Scenarios 7 & 8: Period Closing, Closed-Period Rejection, Reopen & Reprocess ── */
    const march = periods2026.find((p) => p.code === '2026-03')!;

    // Draft in 2026-03 blocks period closing
    const marchDraft = await request(app.getHttpServer())
      .post('/api/v1/accounting/entries')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId: testCompanyId,
        journalId: journalByCode.get('DIARIO'),
        documentDate: '2026-03-10',
        competenceDate: '2026-03-10',
        memo: 'Rascunho bloqueando fechamento',
        lines: [
          { accountId: accByCode.get('4.2.02.001'), nature: 'DEBIT', amount: '10.00' },
          { accountId: accByCode.get('1.1.01.002'), nature: 'CREDIT', amount: '10.00' },
        ],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/accounting/periods/${march.id}/close`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({ reason: 'Tentativa com rascunho' })
      .expect(409);

    await request(app.getHttpServer())
      .delete(`/api/v1/accounting/entries/${marchDraft.body.id}`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .expect(200);

    // Close 2026-03 cleanly
    await request(app.getHttpServer())
      .post(`/api/v1/accounting/periods/${march.id}/close`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({ reason: 'Fechamento regular março/2026' })
      .expect(201);

    // Scenario 8: Attempt manual entry in closed period 2026-03 -> 409
    await request(app.getHttpServer())
      .post('/api/v1/accounting/entries')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId: testCompanyId,
        journalId: journalByCode.get('DIARIO'),
        documentDate: '2026-03-15',
        competenceDate: '2026-03-15',
        memo: 'Tentativa em período fechado',
        postImmediately: true,
        lines: [
          { accountId: accByCode.get('4.2.02.001'), nature: 'DEBIT', amount: '25.00' },
          { accountId: accByCode.get('1.1.01.002'), nature: 'CREDIT', amount: '25.00' },
        ],
      })
      .expect(409);

    // Attempt automatic integration targeting closed period 2026-03 -> FAILED PERIOD_CLOSED -> Reopen -> Reprocess
    const closedAdjMv = await prisma.stockMovement.create({
      data: {
        organizationId: orgAId,
        companyId: testCompanyId,
        warehouseId: testWhId,
        locationId: testLocId,
        catalogItemId: testItemId,
        type: 'ADJUST_POS',
        quantity: 1,
        unitCost: 50,
        resultingOnHand: 7,
        resultingReserved: 0,
        resultingBlocked: 0,
        sourceDocType: 'MARCH_ADJ',
        sourceDocId: crypto.randomUUID(),
        createdAt: new Date('2026-03-20T12:00:00Z'),
        idempotencyKey: `march-adj-${ts}`,
      },
    });
    const closedEvt = await prisma.outboxEvent.create({
      data: {
        organizationId: orgAId,
        eventType: EVENT_TYPES.INVENTORY_STOCK_ADJUSTED,
        aggregateType: 'stock_movement',
        aggregateId: closedAdjMv.id,
        payload: {},
        createdAt: new Date('2026-03-20T12:00:00Z'),
        idempotencyKey: `evt-march-adj-${ts}`,
      },
    });
    const closedFail = await integrationSvc.processOutboxEvent(closedEvt.id, null);
    expect(closedFail.status).toBe('FAILED');
    expect((closedFail as { errorCode?: string }).errorCode).toBe('PERIOD_CLOSED');

    // Reopen 2026-03 with audit reason, then reprocess!
    await request(app.getHttpServer())
      .post(`/api/v1/accounting/periods/${march.id}/reopen`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({ reason: 'Ajuste de inventário retroativo autorizado' })
      .expect(201);

    const reprocessed = await request(app.getHttpServer())
      .post(`/api/v1/accounting/integrations/${(closedFail as { id: string }).id}/reprocess`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({ reason: 'Reprocessamento após reabertura' })
      .expect(201);
    expect(reprocessed.body.status).toBe('PROCESSED');

    /* ── Scenario 10 (pre-closing): Verify Trial Balance, Balance Sheet, DRE & Balance Consistency ── */
    // Exact balances expected:
    // - Estoque (1.1.04.001): +500 (GR) -200 (CMV) +50 (Adj) = 350.00 DEBIT
    // - GR/IR (2.1.01.002): +500 CR -500 DR = 0.00
    // - Fornecedores (2.1.01.001): +500 CR -200 DR = 300.00 CREDIT
    // - Clientes (1.1.03.001): +500 DR -350 CR = 150.00 DEBIT
    // - Bancos (1.1.01.002): -205 (Pay+fee) +350 (Rec) -80 (Exp) = 65.00 DEBIT (net movement; note 99 & -99 reversed = 0)
    //   Total Assets = 350 + 150 + 65 = 565.00
    //   Total Liabilities = 300.00
    // - P&L:
    //   Receita Vendas = 500.00 CR
    //   CMV = 200.00 DR
    //   Despesas Admin = 80.00 DR
    //   Outras Receitas (Sobra Estoque) = 50.00 CR
    //   Despesas Financeiras (Tarifa) = 5.00 DR
    //   Net Result = 500 - 200 - 80 + 50 - 5 = 265.00 PROFIT!
    //   Check Accounting Equation: Assets (565.00) == Liabilities (300.00) + NetResult (265.00) = 565.00!

    const tbRes = await request(app.getHttpServer())
      .get(`/api/v1/accounting/reports/trial-balance?companyId=${testCompanyId}&fiscalYearId=${fy2026Id}`)
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(tbRes.body.totals.isBalanced).toBe(true);

    const row = (code: string) =>
      (tbRes.body.rows as Array<{ code: string; closingBalance: string }>).find((r) => r.code === code)!;
    expect(Number(row('1.1.04.001').closingBalance)).toBe(350);
    expect(Number(row('2.1.01.002').closingBalance)).toBe(0);
    expect(Number(row('2.1.01.001').closingBalance)).toBe(300);
    expect(Number(row('1.1.03.001').closingBalance)).toBe(150);
    expect(Number(row('1.1.01.002').closingBalance)).toBe(65);
    expect(Number(row('3.1.01.001').closingBalance)).toBe(500);
    expect(Number(row('4.1.01.001').closingBalance)).toBe(200);
    expect(Number(row('4.2.02.001').closingBalance)).toBe(80);
    expect(Number(row('4.3.01.001').closingBalance)).toBe(5);
    expect(Number(row('3.2.01.002').closingBalance)).toBe(50);

    const bsRes = await request(app.getHttpServer())
      .get(`/api/v1/accounting/reports/balance-sheet?companyId=${testCompanyId}&fiscalYearId=${fy2026Id}`)
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(bsRes.body.totals.isBalanced).toBe(true);
    expect(Number(bsRes.body.totals.totalAssets)).toBe(565);
    expect(Number(bsRes.body.totals.totalLiabilities)).toBe(300);
    expect(Number(bsRes.body.totals.unclosedPeriodResult)).toBe(265);
    expect(Number(bsRes.body.totals.totalLiabilitiesAndEquity)).toBe(565);

    const dreRes = await request(app.getHttpServer())
      .get(`/api/v1/accounting/reports/income-statement?companyId=${testCompanyId}&fiscalYearId=${fy2026Id}`)
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(Number(dreRes.body.summary.grossRevenue)).toBe(500);
    expect(Number(dreRes.body.summary.cogs)).toBe(200);
    expect(Number(dreRes.body.summary.grossProfit)).toBe(300);
    expect(Number(dreRes.body.summary.operatingExpenses)).toBe(80);
    expect(Number(dreRes.body.summary.otherRevenue)).toBe(50);
    expect(Number(dreRes.body.summary.financialExpenses)).toBe(5);
    expect(Number(dreRes.body.summary.netResult)).toBe(265);

    // Check Ledger running balance for Bancos (1.1.01.002)
    const ledgerRes = await request(app.getHttpServer())
      .get(
        `/api/v1/accounting/reports/ledger?companyId=${testCompanyId}&fiscalYearId=${fy2026Id}&accountId=${accByCode.get('1.1.01.002')}`,
      )
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(Number(ledgerRes.body.closingBalance)).toBe(65);
    expect(ledgerRes.body.movements.length).toBeGreaterThanOrEqual(5);

    // Check materialized balance consistency vs sum of posted lines
    const verifyRes = await request(app.getHttpServer())
      .get(`/api/v1/accounting/balances/verify?companyId=${testCompanyId}`)
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(verifyRes.body.isConsistent).toBe(true);
    expect(verifyRes.body.mismatches).toEqual([]);

    // Verify cost center dimension report captures the R$ 80.00 administrative expense
    const dimRes = await request(app.getHttpServer())
      .get(`/api/v1/accounting/reports/dimensions?companyId=${testCompanyId}&fiscalYearId=${fy2026Id}`)
      .set('Cookie', admin.cookie)
      .expect(200);
    const ccRow = (dimRes.body.costCenters as Array<{ id: string; debit: string; credit: string; net: string }>).find((c) => c.id === testCostCenterId);
    expect(ccRow).toBeTruthy();
    expect(Number(ccRow!.debit)).toBe(179);
    expect(Number(ccRow!.credit)).toBe(99);
    expect(Number(ccRow!.net)).toBe(80);

    /* ── Scenario 9: Close All Periods & Execute Year-End Fiscal Closing ── */
    for (const p of periods2026) {
      await request(app.getHttpServer())
        .post(`/api/v1/accounting/periods/${p.id}/close`)
        .set('Cookie', admin.cookie)
        .set('x-csrf-token', admin.csrf)
        .send({ reason: 'Fechamento para apuração anual 2026' })
        .expect(201);
    }

    const closeFyRes = await request(app.getHttpServer())
      .post(`/api/v1/accounting/fiscal-years/${fy2026Id}/close`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({ nextFiscalYearId: fy2027Id })
      .expect(201);
    expect(closeFyRes.body.closingEntryNumber).toMatch(/^ENC-/);
    expect(Number(closeFyRes.body.netResult)).toBe(265);
    expect(closeFyRes.body.profitOrLoss).toBe('PROFIT');
    expect(closeFyRes.body.carriedAccountsCount).toBeGreaterThanOrEqual(4);

    // Duplicate fiscal year closing rejected
    await request(app.getHttpServer())
      .post(`/api/v1/accounting/fiscal-years/${fy2026Id}/close`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({})
      .expect(409);

    // After year-end closing:
    // 1. Balance Sheet for FY-2026 shows unclosedPeriodResult = 0.00 and Equity = 265.00!
    const bsAfter = await request(app.getHttpServer())
      .get(`/api/v1/accounting/reports/balance-sheet?companyId=${testCompanyId}&fiscalYearId=${fy2026Id}`)
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(bsAfter.body.totals.isBalanced).toBe(true);
    expect(Number(bsAfter.body.totals.unclosedPeriodResult)).toBe(0);
    expect(Number(bsAfter.body.totals.totalEquityRecorded)).toBe(265);

    // 2. FY-2027 carries opening patrimonial balances (Assets = 565, Liabilities = 300, Equity = 265, P&L = 0)!
    const tb2027 = await request(app.getHttpServer())
      .get(`/api/v1/accounting/reports/trial-balance?companyId=${testCompanyId}&fiscalYearId=${fy2027Id}`)
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(tb2027.body.totals.isBalanced).toBe(true);
    const row27 = (code: string) =>
      (tb2027.body.rows as Array<{ code: string; openingBalance: string }>).find((r) => r.code === code)!;
    expect(Number(row27('1.1.04.001').openingBalance)).toBe(350);
    expect(Number(row27('1.1.03.001').openingBalance)).toBe(150);
    expect(Number(row27('1.1.01.002').openingBalance)).toBe(65);
    expect(Number(row27('2.1.01.001').openingBalance)).toBe(300);
    expect(Number(row27('2.3.02.001').openingBalance)).toBe(265);
    expect(Number(row27('3.1.01.001').openingBalance)).toBe(0);
    expect(Number(row27('4.1.01.001').openingBalance)).toBe(0);
  }, 60000);

  it('handles missing posting rule -> reprocess, production WIP/FG, and logistics freight AP in FY-2027', async () => {
    const admin = await login('admin@core.local', testCompanyId);
    const ts = Date.now();
    const y27Date = new Date('2027-02-10T12:00:00Z');

    // 1. Missing rule on LOGISTICS_LOAD AP -> FAILED (MISSING_POSTING_RULE) -> create rule -> reprocess succeeds
    const loadId = crypto.randomUUID();
    const freightPayable = await prisma.payable.create({
      data: {
        organizationId: orgAId,
        companyId: testCompanyId,
        branchId: testBranchId,
        partnerId: testPartnerId,
        number: `AP-FRT-${ts}`,
        sourceDocType: 'LOGISTICS_LOAD',
        sourceDocId: loadId,
        installment: 1,
        installmentCount: 1,
        issueDate: y27Date,
        competenceDate: y27Date,
        dueDate: y27Date,
        originalAmount: 120,
        openAmount: 120,
        paidAmount: 0,
        status: 'OPEN',
        recognitionKey: `ap-frt-${ts}`,
      },
    });
    const frtEvt = await prisma.outboxEvent.create({
      data: {
        organizationId: orgAId,
        eventType: EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED,
        aggregateType: 'logistics_load',
        aggregateId: loadId,
        payload: { payableIds: [freightPayable.id] },
        createdAt: y27Date,
        idempotencyKey: `evt-frt-${ts}`,
      },
    });
    const failMissing = await integrationSvc.processOutboxEvent(frtEvt.id, null);
    expect(failMissing.status).toBe('FAILED');
    expect((failMissing as { errorCode?: string }).errorCode).toBe('MISSING_POSTING_RULE');

    // Now configure the missing LOGISTICS_LOAD posting rule via API
    await request(app.getHttpServer())
      .post('/api/v1/accounting/posting-rules')
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId: testCompanyId,
        chartId: testChartId,
        journalId: journalByCode.get('FIN'),
        code: 'R-AP-FREIGHT',
        name: 'Frete Logístico AP',
        eventType: EVENT_TYPES.FINANCE_PAYABLE_RECOGNIZED,
        sourceDocType: 'LOGISTICS_LOAD',
        debitAccountId: accByCode.get('4.1.03.001'),
        creditAccountId: accByCode.get('2.1.01.001'),
        memoTemplate: 'Frete {{docNumber}}',
        isActive: true,
      })
      .expect(201);

    const reprocessedFrt = await request(app.getHttpServer())
      .post(`/api/v1/accounting/integrations/${(failMissing as { id: string }).id}/reprocess`)
      .set('Cookie', admin.cookie)
      .set('x-csrf-token', admin.csrf)
      .send({ reason: 'Regra R-AP-FREIGHT configurada' })
      .expect(201);
    expect(reprocessedFrt.body.status).toBe('PROCESSED');

    // 2. Production WIP Issue & Finished Goods Receipt in FY-2027 (DR WIP 40 / CR Estoque 40, then DR Acabados 40 / CR WIP 40)
    const op = await prisma.productionOrder.create({
      data: {
        organizationId: orgAId,
        companyId: testCompanyId,
        branchId: testBranchId,
        number: `OP-${ts}`,
        catalogItemId: testItemId,
        warehouseId: testWhId,
        qtyPlanned: 2,
        unitCode: 'UN',
        status: 'IN_PROGRESS',
        idempotencyKey: `op-${ts}`,
      },
    });

    const prodIssueEvt = await prisma.outboxEvent.create({
      data: {
        organizationId: orgAId,
        eventType: EVENT_TYPES.PRODUCTION_MATERIAL_ISSUED,
        aggregateType: 'production_order',
        aggregateId: op.id,
        payload: { kind: 'ISSUE', quantity: '2', unitCost: '20' },
        createdAt: y27Date,
        idempotencyKey: `evt-prod-iss-${ts}`,
      },
    });
    const issRes = await integrationSvc.processOutboxEvent(prodIssueEvt.id, null);
    expect(issRes.status).toBe('PROCESSED');

    const prodFgEvt = await prisma.outboxEvent.create({
      data: {
        organizationId: orgAId,
        eventType: EVENT_TYPES.PRODUCTION_FG_RECEIVED,
        aggregateType: 'production_order',
        aggregateId: op.id,
        payload: { quantity: '2', unitCost: '20' },
        createdAt: y27Date,
        idempotencyKey: `evt-prod-fg-${ts}`,
      },
    });
    const fgRes = await integrationSvc.processOutboxEvent(prodFgEvt.id, null);
    expect(fgRes.status).toBe('PROCESSED');

    // Check Trial Balance in FY-2027: WIP nets to 0, Acabados = 40.00, Fretes = 120.00, Fornecedores = 300 + 120 = 420.00
    const tb27 = await request(app.getHttpServer())
      .get(`/api/v1/accounting/reports/trial-balance?companyId=${testCompanyId}&fiscalYearId=${fy2027Id}`)
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(tb27.body.totals.isBalanced).toBe(true);
    const r27 = (code: string) =>
      (tb27.body.rows as Array<{ code: string; closingBalance: string }>).find((r) => r.code === code)!;
    expect(Number(r27('1.1.04.002').closingBalance)).toBe(0);
    expect(Number(r27('1.1.04.003').closingBalance)).toBe(40);
    expect(Number(r27('4.1.03.001').closingBalance)).toBe(120);
    expect(Number(r27('2.1.01.001').closingBalance)).toBe(420);
  }, 30000);
});
