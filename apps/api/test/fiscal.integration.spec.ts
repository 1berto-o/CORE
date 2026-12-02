import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { EVENT_TYPES } from '@core/contracts';
import cookieParser from 'cookie-parser';
import * as crypto from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

const hasDb = !!process.env.DATABASE_URL;

(hasDb ? describe : describe.skip)('Fiscal & Brazilian Tax Module integration', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const password = 'CoreAdmin!2024';

  let orgAId: string;
  let testCompanyId: string;
  let testPartnerId: string;
  let testTaxPartnerId: string;
  let testJournalId: string;
  let testDebitAccId: string;
  let testCreditAccId: string;
  let createdRuleId: string;
  let conflictRuleAId: string;
  let conflictRuleBId: string;
  let docId: string;
  let periodId: string;
  let apurationId: string;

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

  function signFiscalWorker(outboxEventId: string, secretOverride?: string) {
    const ts = String(Date.now());
    const secret = secretOverride ?? process.env.WORKER_INTERNAL_SECRET!;
    const sig = crypto
      .createHmac('sha256', secret)
      .update(`${ts}:fiscal:${outboxEventId}`)
      .digest('hex');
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
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    prisma = app.get(PrismaService);
    const orgA = await prisma.organization.findUniqueOrThrow({ where: { slug: 'acme-demo' } });
    orgAId = orgA.id;

    // Isolated test company inside orgA so baseline companies stay pristine
    const suffix = Date.now().toString().slice(-6);
    const createdCompany = await prisma.company.create({
      data: {
        organizationId: orgAId,
        document: `99888777${suffix}`,
        legalName: `Fiscal Test SP LTDA ${suffix}`,
        tradeName: `Fiscal Test ${suffix}`,
        state: 'SP',
        city: 'São Paulo',
        country: 'BR',
      },
    });
    testCompanyId = createdCompany.id;

    const partner = await prisma.businessPartner.create({
      data: {
        organizationId: orgAId,
        isCustomer: true,
        isSupplier: true,
        personType: 'ORGANIZATION',
        legalName: `Cliente & Fornecedor Fiscal ${suffix}`,
        tradeName: `Parceiro Fiscal ${suffix}`,
        document: `88777666${suffix}`,
        addresses: {
          create: {
            type: 'PRIMARY',
            street: 'Av Paulista',
            number: '100',
            city: 'São Paulo',
            state: 'SP',
            postalCode: '01310-100',
            isPrimary: true,
          },
        },
      },
    });
    testPartnerId = partner.id;

    const taxPartner =
      (await prisma.businessPartner.findFirst({
        where: { organizationId: orgAId, document: '00394460000141' },
      })) || partner;
    testTaxPartnerId = taxPartner.id;

    // Grant testCompany membership to admin & viewer if needed (orgA ADMIN has org-wide roles)
    const adminUser = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@core.local' } });
    await prisma.companyMembership.upsert({
      where: { companyId_userId: { companyId: testCompanyId, userId: adminUser.id } },
      update: { status: 'ACTIVE' },
      create: { organizationId: orgAId, companyId: testCompanyId, userId: adminUser.id, status: 'ACTIVE' },
    });

    // Accounting chart/accounts/journal for explicit apuration posting test
    const chart = await prisma.accountingChart.create({
      data: {
        organizationId: orgAId,
        companyId: testCompanyId,
        code: `PC-FISC-${suffix}`,
        name: `Plano Fiscal Test ${suffix}`,
        status: 'ACTIVE',
      },
    });
    const debitAcc = await prisma.accountingAccount.create({
      data: {
        organizationId: orgAId,
        chartId: chart.id,
        code: '4.2.05.001',
        name: 'Despesa Tributária',
        accountType: 'EXPENSE',
        nature: 'DEBIT',
        level: 4,
        isAnalytical: true,
      },
    });
    const creditAcc = await prisma.accountingAccount.create({
      data: {
        organizationId: orgAId,
        chartId: chart.id,
        code: '2.1.04.001',
        name: 'Tributos a Recolher',
        accountType: 'LIABILITY',
        nature: 'CREDIT',
        level: 4,
        isAnalytical: true,
      },
    });
    const fy = await prisma.accountingFiscalYear.create({
      data: {
        organizationId: orgAId,
        companyId: testCompanyId,
        code: `FY-FISC-${suffix}`,
        name: 'Exercício Fiscal 2026',
        startDate: new Date('2026-01-01T00:00:00Z'),
        endDate: new Date('2026-12-31T00:00:00Z'),
        status: 'OPEN',
      },
    });
    await prisma.accountingPeriod.create({
      data: {
        organizationId: orgAId,
        companyId: testCompanyId,
        fiscalYearId: fy.id,
        periodNumber: 12,
        code: '2026-12',
        name: 'Dezembro 2026',
        startDate: new Date('2026-12-01T00:00:00Z'),
        endDate: new Date('2026-12-31T00:00:00Z'),
        status: 'OPEN',
      },
    });
    const journal = await prisma.accountingJournal.create({
      data: {
        organizationId: orgAId,
        companyId: testCompanyId,
        code: 'FISC',
        name: 'Diário Fiscal',
        journalType: 'GENERAL',
      },
    });
    testJournalId = journal.id;
    testDebitAccId = debitAcc.id;
    testCreditAccId = creditAcc.id;
  }, 60_000);

  afterAll(async () => {
    if (prisma && testCompanyId) {
      // Remove only isolated test records we created
      await prisma.fiscalIntegration.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.fiscalObligationReport.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.fiscalDivergence.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.fiscalTaxObligation.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.fiscalApurationAdjustment.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.fiscalApuration.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.fiscalDocument.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.fiscalTaxCalculation.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.fiscalPeriod.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.taxRule.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.companyFiscalProfile.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.payable.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.accountingEntry.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.accountingJournal.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.accountingPeriod.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.accountingFiscalYear.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.accountingChart.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.companyMembership.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.auditLog.deleteMany({ where: { companyId: testCompanyId } });
      await prisma.company.deleteMany({ where: { id: testCompanyId } });
      if (testPartnerId) {
        await prisma.businessPartner.deleteMany({ where: { id: testPartnerId } });
      }
    }
    if (app) await app.close();
  });

  it('1. Configures company fiscal profile & validates NCM/CFOP reference import', async () => {
    const auth = await login('admin@core.local', testCompanyId);

    const profRes = await request(app.getHttpServer())
      .put('/api/v1/fiscal/company-profile')
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({
        companyId: testCompanyId,
        taxRegime: 'LUCRO_REAL',
        uf: 'SP',
        municipalityCode: '3550308',
        municipalityName: 'São Paulo',
        stateRegistration: '110042490114',
        taxReformMode: 'TRANSITION_COEXISTENCE',
        taxAuthorityPartnerId: testTaxPartnerId,
      })
      .expect(200);

    expect(profRes.body.taxRegime).toBe('LUCRO_REAL');
    expect(profRes.body.uf).toBe('SP');

    // Invalid NCM format rejected cleanly
    await request(app.getHttpServer())
      .post('/api/v1/fiscal/reference-tables/import')
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({
        tableType: 'NCM',
        version: 'BAD-NCM',
        source: 'Test',
        validFrom: '2026-01-01',
        items: [{ code: '123', description: 'Invalid NCM' }],
      })
      .expect(400);
  });

  it('2. Creates versioned tax rule, calculates Decimal taxes, detects rule conflicts (409), and preserves historical snapshots across rule versions', async () => {
    const auth = await login('admin@core.local', testCompanyId);
    const uniqueSuffix = Date.now().toString().slice(-5);

    // Company-specific IPI rule at 10%
    const ruleRes = await request(app.getHttpServer())
      .post('/api/v1/fiscal/rules')
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({
        companyId: testCompanyId,
        code: `IPI-SPEC-${uniqueSuffix}`,
        name: 'IPI Teste Específico',
        taxType: 'IPI',
        validFrom: '2026-01-01',
        taxRegime: 'LUCRO_REAL',
        ncmPrefix: '8471',
        ratePercent: '10.0000',
        priority: 10,
        legalBasis: 'TIPI Decreto 11.158/2022',
        ruleOrigin: 'TESTE_INTEGRACAO',
      })
      .expect(201);
    createdRuleId = ruleRes.body.id;

    // Create document with v1 rule (IPI = 10% over 100.55 => 10.06 ROUND_HALF_UP)
    const docRes = await request(app.getHttpServer())
      .post('/api/v1/fiscal/documents')
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({
        companyId: testCompanyId,
        partnerId: testPartnerId,
        model: 'NFE',
        direction: 'OUTBOUND',
        operationType: 'SALE',
        originUf: 'SP',
        destUf: 'SP',
        competenceDate: '2026-12-02',
        items: [
          {
            itemCode: 'ITEM-ROUND',
            itemName: 'Produto Arredondamento',
            itemType: 'PRODUCT',
            ncm: '84713019',
            cfop: '5102',
            quantity: '1',
            unitPrice: '100.55',
          },
        ],
      })
      .expect(201);

    docId = docRes.body.id;
    const ipiTaxBefore = docRes.body.items[0].taxes.find((t: { taxType: string }) => t.taxType === 'IPI');
    expect(ipiTaxBefore).toBeTruthy();
    expect(ipiTaxBefore.taxAmount).toBe('10.06');
    expect(ipiTaxBefore.ruleVersionNumber).toBe(1);

    // Version rule to v2 with 15%
    await request(app.getHttpServer())
      .post(`/api/v1/fiscal/rules/${createdRuleId}/versions`)
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({
        validFrom: '2026-01-01',
        taxRegime: 'LUCRO_REAL',
        ncmPrefix: '8471',
        ratePercent: '15.0000',
        priority: 10,
        legalBasis: 'TIPI Atualização v2',
        ruleOrigin: 'TESTE_INTEGRACAO_V2',
        changeReason: 'Atualização alíquota para 15%',
      })
      .expect(201);

    // Historical document snapshot MUST remain 10.06 (v1)!
    const reloadedDoc = await request(app.getHttpServer())
      .get(`/api/v1/fiscal/documents/${docId}`)
      .set('Cookie', auth.cookie)
      .expect(200);
    const ipiTaxAfter = reloadedDoc.body.items[0].taxes.find((t: { taxType: string }) => t.taxType === 'IPI');
    expect(ipiTaxAfter.taxAmount).toBe('10.06');
    expect(ipiTaxAfter.ruleVersionNumber).toBe(1);

    // Conflicting rules at identical priority + specificity must fail with 409 Conflict
    const c1 = await request(app.getHttpServer())
      .post('/api/v1/fiscal/rules')
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({
        companyId: testCompanyId,
        code: `CONF-A-${uniqueSuffix}`,
        name: 'Conflito A',
        taxType: 'IS',
        validFrom: '2026-01-01',
        ncmPrefix: '8471',
        ratePercent: '2.0000',
        priority: 5,
        legalBasis: 'Teste A',
        ruleOrigin: 'TESTE',
      })
      .expect(201);
    conflictRuleAId = c1.body.id;

    const c2 = await request(app.getHttpServer())
      .post('/api/v1/fiscal/rules')
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({
        companyId: testCompanyId,
        code: `CONF-B-${uniqueSuffix}`,
        name: 'Conflito B',
        taxType: 'IS',
        validFrom: '2026-01-01',
        ncmPrefix: '8471',
        ratePercent: '3.0000',
        priority: 5,
        legalBasis: 'Teste B',
        ruleOrigin: 'TESTE',
      })
      .expect(201);
    conflictRuleBId = c2.body.id;

    await request(app.getHttpServer())
      .post('/api/v1/fiscal/calculate')
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({
        companyId: testCompanyId,
        operationType: 'SALE',
        originUf: 'SP',
        destUf: 'SP',
        items: [{ itemCode: 'X', itemName: 'X', itemType: 'PRODUCT', ncm: '84713019', cfop: '5102', quantity: '1', unitPrice: '100' }],
      })
      .expect(409);

    // Deactivate conflicting rule B so normal calculation works again
    await request(app.getHttpServer())
      .delete(`/api/v1/fiscal/rules/${conflictRuleBId}`)
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .expect(200);
    await request(app.getHttpServer())
      .delete(`/api/v1/fiscal/rules/${conflictRuleAId}`)
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .expect(200);
  });

  it('3. Prepares internal XML (non-transmitted), generates linked return, runs apuration, sends obligation to Finance without duplicate AP, posts to Accounting idempotently, and enforces closed period lock', async () => {
    const auth = await login('admin@core.local', testCompanyId);

    // Prepare internal XML
    const prepRes = await request(app.getHttpServer())
      .post(`/api/v1/fiscal/documents/${docId}/prepare`)
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({})
      .expect(201);

    expect(prepRes.body.status).toBe('PREPARED_UNTRANSMITTED');
    expect(prepRes.body.transmissionStatus).toBe('NOT_TRANSMITTED');
    expect(prepRes.body.xmlContent).toContain('autorizacaoSefaz="false"');
    periodId = prepRes.body.period.id;

    // Create linked return document (inbound)
    const retRes = await request(app.getHttpServer())
      .post(`/api/v1/fiscal/documents/${docId}/return`)
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({ reason: 'Devolução parcial de teste' })
      .expect(201);
    expect(retRes.body.direction).toBe('INBOUND');
    expect(retRes.body.returnedDocument.id).toBe(docId);

    // Cancel the return doc so only outbound doc remains in apuration
    await request(app.getHttpServer())
      .post(`/api/v1/fiscal/documents/${retRes.body.id}/cancel`)
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({ reason: 'Cancelamento teste devolução' })
      .expect(201);

    // Run apuration
    const apRes = await request(app.getHttpServer())
      .post('/api/v1/fiscal/apurations/run')
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({ companyId: testCompanyId, periodId })
      .expect(201);

    apurationId = apRes.body.id;
    expect(Number(apRes.body.totalNetPayable)).toBeGreaterThan(0);

    // Generate obligation & single Finance Payable (re-run returns same idempotently)
    const ob1 = await request(app.getHttpServer())
      .post(`/api/v1/fiscal/apurations/${apurationId}/obligations`)
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({ taxType: 'ICMS', dueDate: '2026-12-20', createFinancePayable: true })
      .expect(201);
    expect(ob1.body.payableId).toBeTruthy();

    const ob2 = await request(app.getHttpServer())
      .post(`/api/v1/fiscal/apurations/${apurationId}/obligations`)
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({ taxType: 'ICMS', dueDate: '2026-12-20', createFinancePayable: true })
      .expect(201);
    expect(ob2.body.id).toBe(ob1.body.id);
    expect(ob2.body.payableId).toBe(ob1.body.payableId);

    // Explicit Accounting posting idempotency
    const acct1 = await request(app.getHttpServer())
      .post(`/api/v1/fiscal/apurations/${apurationId}/post-accounting`)
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({
        journalId: testJournalId,
        debitAccountId: testDebitAccId,
        creditAccountId: testCreditAccId,
      })
      .expect(201);

    const acct2 = await request(app.getHttpServer())
      .post(`/api/v1/fiscal/apurations/${apurationId}/post-accounting`)
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({
        journalId: testJournalId,
        debitAccountId: testDebitAccId,
        creditAccountId: testCreditAccId,
      })
      .expect(201);
    expect(acct2.body.id).toBe(acct1.body.id);

    // Pre-validate SPED Fiscal
    const spedRes = await request(app.getHttpServer())
      .post('/api/v1/fiscal/accessory-reports/generate')
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({ companyId: testCompanyId, periodId, obligationType: 'SPED_FISCAL' })
      .expect(201);
    expect(spedRes.body.readiness).toBe('INTERNAL_DRAFT_READY');

    // Close period -> block new document -> reopen cleanly
    await request(app.getHttpServer())
      .post(`/api/v1/fiscal/periods/${periodId}/close`)
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({ reason: 'Fechamento de teste' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/fiscal/documents')
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({
        companyId: testCompanyId,
        model: 'NFE',
        direction: 'OUTBOUND',
        operationType: 'SALE',
        originUf: 'SP',
        destUf: 'SP',
        competenceDate: '2026-12-10',
        items: [{ itemCode: 'LOCK', itemName: 'Lock', itemType: 'PRODUCT', ncm: '84713019', cfop: '5102', quantity: '1', unitPrice: '10' }],
      })
      .expect(409);

    await request(app.getHttpServer())
      .post(`/api/v1/fiscal/periods/${periodId}/reopen`)
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({ reason: 'Reabertura controlada' })
      .expect(201);
  });

  it('4. Processes Outbox events idempotently via signed internal endpoint & enforces multi-tenant isolation, RBAC and AuditLog', async () => {
    // Reject unsigned internal worker call
    const fakeOutbox = await prisma.outboxEvent.create({
      data: {
        organizationId: orgAId,
        eventType: EVENT_TYPES.SALES_ORDER_CONFIRMED,
        aggregateType: 'sales_order',
        aggregateId: '00000000-0000-4000-8000-000000000123',
        payload: { companyId: testCompanyId },
        idempotencyKey: `test-fiscal-outbox-${Date.now()}`,
      },
    });

    await request(app.getHttpServer())
      .post(`/api/v1/fiscal/internal/process-event/${fakeOutbox.id}`)
      .send({})
      .expect(401);

    // JWT_ACCESS_SECRET must be rejected when dedicated WORKER_INTERNAL_SECRET is active
    const legacyAttempt = signFiscalWorker(fakeOutbox.id, process.env.JWT_ACCESS_SECRET!);
    await request(app.getHttpServer())
      .post(`/api/v1/fiscal/internal/process-event/${fakeOutbox.id}`)
      .set('x-worker-ts', legacyAttempt.ts)
      .set('x-worker-sig', legacyAttempt.sig)
      .send({})
      .expect(401);

    // Signed internal worker call handles missing SO gracefully as FAILED integration (never crashes ERP)
    const { ts, sig } = signFiscalWorker(fakeOutbox.id);
    const intRes = await request(app.getHttpServer())
      .post(`/api/v1/fiscal/internal/process-event/${fakeOutbox.id}`)
      .set('x-worker-ts', ts)
      .set('x-worker-sig', sig)
      .send({})
      .expect(201);
    expect(intRes.body.status).toBe('FAILED');
    expect(intRes.body.attempts).toBe(1);

    await prisma.fiscalIntegration.deleteMany({ where: { id: intRes.body.id } });
    await prisma.outboxEvent.deleteMany({ where: { id: fakeOutbox.id } });

    // Multi-tenant isolation: orgB admin cannot read orgA document
    const betaAuth = await login('admin@beta.local');
    await request(app.getHttpServer())
      .get(`/api/v1/fiscal/documents/${docId}`)
      .set('Cookie', betaAuth.cookie)
      .expect(404);

    // RBAC: viewer cannot create rules or documents
    const viewerAuth = await login('viewer@core.local');
    await request(app.getHttpServer())
      .post('/api/v1/fiscal/rules')
      .set('Cookie', viewerAuth.cookie)
      .set('x-csrf-token', viewerAuth.csrf)
      .send({ code: 'NOPE', name: 'Nope', taxType: 'ICMS', validFrom: '2026-01-01', ratePercent: '18', legalBasis: 'x', ruleOrigin: 'x' })
      .expect(403);

    // Audit trail recorded for fiscal actions
    const auditLogs = await prisma.auditLog.count({
      where: { organizationId: orgAId, action: { startsWith: 'fiscal.' } },
    });
    expect(auditLogs).toBeGreaterThanOrEqual(5);
  });

  it('5. Voids draft document, adjusts apuration math, and processes real SalesOrder Outbox event idempotently', async () => {
    const auth = await login('admin@core.local', testCompanyId);

    // Void a draft document
    const draftRes = await request(app.getHttpServer())
      .post('/api/v1/fiscal/documents')
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({
        companyId: testCompanyId,
        model: 'NFE',
        direction: 'OUTBOUND',
        operationType: 'SALE',
        originUf: 'SP',
        destUf: 'SP',
        competenceDate: '2026-12-03',
        items: [{ itemCode: 'VOID-1', itemName: 'Item Inutilizado', itemType: 'PRODUCT', ncm: '84713019', cfop: '5102', quantity: '1', unitPrice: '50' }],
      })
      .expect(201);

    const voidRes = await request(app.getHttpServer())
      .post(`/api/v1/fiscal/documents/${draftRes.body.id}/void`)
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({ reason: 'Numeração pulada em contingência interna' })
      .expect(201);
    expect(voidRes.body.status).toBe('VOIDED_INUTILIZED');

    // Adjustment reduces net payable accurately
    const adjRes = await request(app.getHttpServer())
      .post(`/api/v1/fiscal/apurations/${apurationId}/adjustments`)
      .set('Cookie', auth.cookie)
      .set('x-csrf-token', auth.csrf)
      .send({
        taxType: 'ICMS',
        kind: 'CREDIT_ADJUST',
        amount: '5.00',
        reason: 'Crédito extemporâneo validado',
      })
      .expect(201);
    const icmsLine = adjRes.body.lines.find((l: { taxType: string }) => l.taxType === 'ICMS');
    expect(Number(icmsLine.adjustmentsCredit)).toBe(5);

    // Confirmed SalesOrder -> Outbox event -> FiscalDocument idempotent creation
    const so = await prisma.salesOrder.create({
      data: {
        organizationId: orgAId,
        companyId: testCompanyId,
        partnerId: testPartnerId,
        number: `SO-FISC-${Date.now().toString().slice(-5)}`,
        status: 'CONFIRMED',
        subtotalAmount: '500.00',
        totalAmount: '500.00',
        confirmedAt: new Date('2026-12-05T12:00:00Z'),
        items: {
          create: {
            lineNumber: 1,
            itemCode: 'SKU-OUTBOX',
            itemName: 'Produto Outbox',
            itemType: 'PRODUCT',
            unitCode: 'UN',
            quantity: '2',
            unitPrice: '250.00',
            lineTotal: '500.00',
          },
        },
      },
    });
    const outboxEvt = await prisma.outboxEvent.create({
      data: {
        organizationId: orgAId,
        eventType: EVENT_TYPES.SALES_ORDER_CONFIRMED,
        aggregateType: 'sales_order',
        aggregateId: so.id,
        payload: { companyId: testCompanyId },
        idempotencyKey: `test-so-fiscal-${so.id}`,
      },
    });

    const sig1 = signFiscalWorker(outboxEvt.id);
    const proc1 = await request(app.getHttpServer())
      .post(`/api/v1/fiscal/internal/process-event/${outboxEvt.id}`)
      .set('x-worker-ts', sig1.ts)
      .set('x-worker-sig', sig1.sig)
      .send({})
      .expect(201);
    expect(proc1.body.status).toBe('PROCESSED');
    expect(proc1.body.documentId).toBeTruthy();

    // Repeat call is strictly idempotent (same documentId, zero duplicate)
    const sig2 = signFiscalWorker(outboxEvt.id);
    const proc2 = await request(app.getHttpServer())
      .post(`/api/v1/fiscal/internal/process-event/${outboxEvt.id}`)
      .set('x-worker-ts', sig2.ts)
      .set('x-worker-sig', sig2.sig)
      .send({})
      .expect(201);
    expect(proc2.body.documentId).toBe(proc1.body.documentId);

    await prisma.fiscalIntegration.deleteMany({ where: { id: proc1.body.id } });
    await prisma.outboxEvent.deleteMany({ where: { id: outboxEvt.id } });
    await prisma.salesOrder.deleteMany({ where: { id: so.id } });
  });
});
