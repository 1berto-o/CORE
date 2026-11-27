import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

const hasDb = !!process.env.DATABASE_URL;

(hasDb ? describe : describe.skip)('Production integration', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const password = 'CoreAdmin!2024';
  const tag = Date.now().toString(36).toUpperCase();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: true } }),
    );
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  function cookiesOf(res: request.Response) {
    const raw = res.headers['set-cookie'];
    return Array.isArray(raw) ? raw.map((c) => c.split(';')[0]).join('; ') : '';
  }

  async function login(email = 'admin@core.local') {
    const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email, password }).expect(201);
    const cookie = cookiesOf(res);
    const csrf = /core_csrf=([^;]+)/.exec(cookie)?.[1] || '';
    return { cookie, csrf, body: res.body };
  }

  type Session = Awaited<ReturnType<typeof login>>;
  const get = (s: Session, url: string) => request(app.getHttpServer()).get(`/api/v1${url}`).set('Cookie', s.cookie);
  const post = (s: Session, url: string, body: object = {}) =>
    request(app.getHttpServer()).post(`/api/v1${url}`).set('Cookie', s.cookie).set('x-csrf-token', s.csrf).send(body);
  const patch = (s: Session, url: string, body: object = {}) =>
    request(app.getHttpServer()).patch(`/api/v1${url}`).set('Cookie', s.cookie).set('x-csrf-token', s.csrf).send(body);

  async function balance(itemId: string, warehouseId: string) {
    const rows = await prisma.stockBalance.findMany({ where: { catalogItemId: itemId, warehouseId } });
    const n = (f: 'onHand' | 'reserved') => rows.reduce((a, r) => a + Number(r[f]), 0);
    return { onHand: n('onHand'), reserved: n('reserved') };
  }

  it('BOM approval flow, cycle rejection, PO lifecycle with partial report, material issue, MRP and org isolation', async () => {
    const s = await login();
    const companyId = s.body.context.companyId as string;
    const orgId = s.body.context.organizationId as string;

    // ---- fixtures: fresh items (unique codes) so assertions are deterministic
    const unit = await prisma.unitOfMeasure.findFirstOrThrow({ where: { organizationId: orgId, code: 'UN' } });
    const mk = (code: string, name: string) =>
      prisma.catalogItem.create({
        data: { organizationId: orgId, type: 'PRODUCT', code: `${code}-${tag}`, name, unitId: unit.id, avgUnitCost: 10, costPrice: 10 },
      });
    const fg = await mk('T-FG', 'Test finished good');
    const raw = await mk('T-RAW', 'Test raw material');

    const warehouses = await get(s, '/warehouses').expect(200);
    const wh = warehouses.body.find((w: { code: string }) => w.code === 'WH-SP') || warehouses.body[0];
    const stg = wh.locations.find((l: { code: string }) => l.code === 'STG');

    await post(s, '/inventory/adjustments', {
      warehouseId: wh.id, locationId: stg.id, catalogItemId: raw.id, type: 'ADJUST_POS', quantity: 100,
      reason: 'production test stock', idempotencyKey: `prod-test-stock-${tag}`,
    }).expect(201);

    // ---- BOM: approve only from PENDING_APPROVAL
    const bomRes = await post(s, '/boms', {
      companyId, catalogItemId: fg.id, name: `BOM ${tag}`,
      items: [{ componentItemId: raw.id, quantity: 2 }],
    }).expect(201);
    const bomId = bomRes.body.id as string;
    expect(bomRes.body.status).toBe('DRAFT');
    await post(s, `/boms/${bomId}/approve`).expect(400);
    await post(s, `/boms/${bomId}/submit`).expect(201);
    const approved = await post(s, `/boms/${bomId}/approve`).expect(201);
    expect(approved.body.status).toBe('APPROVED');
    await post(s, `/boms/${bomId}/approve`).expect(400);
    const bomDetail = await get(s, `/boms/${bomId}`).expect(200);
    expect(bomDetail.body.items[0].componentCode).toBe(raw.code);

    // ---- cycle detection: RAW -> FG would close FG -> RAW -> FG ; self reference
    const cyc = await post(s, '/boms', {
      companyId, catalogItemId: raw.id, name: 'cycle', items: [{ componentItemId: fg.id, quantity: 1 }],
    }).expect(400);
    expect(JSON.stringify(cyc.body)).toMatch(/cycle/i);
    await post(s, '/boms', {
      companyId, catalogItemId: raw.id, name: 'self', items: [{ componentItemId: raw.id, quantity: 1 }],
    }).expect(400);

    // ---- copy version
    const copy = await post(s, `/boms/${bomId}/copy`).expect(201);
    expect(copy.body.version).toBe(2);
    expect(copy.body.status).toBe('DRAFT');

    // ---- production order lifecycle
    const po = await post(s, '/production-orders', {
      companyId, catalogItemId: fg.id, qtyPlanned: 10, warehouseId: wh.id, idempotencyKey: `po-${tag}`,
    }).expect(201);
    const poId = po.body.id as string;
    expect(po.body.status).toBe('DRAFT');
    expect(po.body.bomSnapshot.items).toHaveLength(1);
    // idempotent create
    const again = await post(s, '/production-orders', {
      companyId, catalogItemId: fg.id, qtyPlanned: 10, idempotencyKey: `po-${tag}`,
    }).expect(201);
    expect(again.body.id).toBe(poId);

    await post(s, `/production-orders/${poId}/release`).expect(400); // must be PLANNED
    await post(s, `/production-orders/${poId}/plan`).expect(201);
    const released = await post(s, `/production-orders/${poId}/release`).expect(201);
    expect(released.body.status).toBe('RELEASED');
    let bal = await balance(raw.id, wh.id);
    expect(bal.reserved).toBe(20); // 2 * 10

    // frozen snapshot after release
    await patch(s, `/production-orders/${poId}`, { bomHeaderId: copy.body.id }).expect(400);
    await patch(s, `/production-orders/${poId}`, { qtyPlanned: 99 }).expect(400);

    // report requires IN_PROGRESS
    await post(s, `/production-orders/${poId}/reports`, { qtyGood: 1 }).expect(400);
    await post(s, `/production-orders/${poId}/start`).expect(201);

    // partial report
    const rep = await post(s, `/production-orders/${poId}/reports`, { qtyGood: 4, qtyRejected: 1, runMinutes: 10 }).expect(201);
    expect(Number(rep.body.order.qtyProduced)).toBe(4);
    expect(Number(rep.body.order.qtyRejected)).toBe(1);
    await post(s, `/production-orders/${poId}/reports`, { qtyGood: 50 }).expect(400); // over tolerance

    // material issue consumes onHand + reservation
    const issue = await post(s, `/production-orders/${poId}/issues`, {
      catalogItemId: raw.id, quantity: 8, idempotencyKey: `iss-${tag}`,
    }).expect(201);
    expect(issue.body.kind).toBe('ISSUE');
    const issueAgain = await post(s, `/production-orders/${poId}/issues`, {
      catalogItemId: raw.id, quantity: 8, idempotencyKey: `iss-${tag}`,
    }).expect(201);
    expect(issueAgain.body.id).toBe(issue.body.id);
    bal = await balance(raw.id, wh.id);
    expect(bal.onHand).toBe(92);
    expect(bal.reserved).toBe(12);
    await post(s, `/production-orders/${poId}/issues`, { catalogItemId: fg.id, quantity: 1 }).expect(400); // not a component

    // return 2 back to stock
    await post(s, `/production-orders/${poId}/issues`, { catalogItemId: raw.id, quantity: 2, kind: 'RETURN' }).expect(201);
    bal = await balance(raw.id, wh.id);
    expect(bal.onHand).toBe(94);
    expect(bal.reserved).toBe(12);

    // receive finished goods with moving average (6 consumed net * 10 = 60 / 4 produced = 15)
    await post(s, `/production-orders/${poId}/receive-fg`, { quantity: 5 }).expect(400); // more than produced
    await post(s, `/production-orders/${poId}/receive-fg`, { quantity: 4 }).expect(201);
    const fgBal = await balance(fg.id, wh.id);
    expect(fgBal.onHand).toBe(4);
    const fgItem = await prisma.catalogItem.findUniqueOrThrow({ where: { id: fg.id } });
    expect(Number(fgItem.avgUnitCost)).toBeCloseTo(15, 4);

    // complete releases unused reservations
    const done = await post(s, `/production-orders/${poId}/complete`).expect(201);
    expect(done.body.status).toBe('COMPLETED');
    expect(Number(done.body.actualCost)).toBeCloseTo(60, 2);
    bal = await balance(raw.id, wh.id);
    expect(bal.reserved).toBe(0);
    expect(bal.onHand).toBe(94);
    await post(s, `/production-orders/${poId}/cancel`).expect(400);

    // zero production cannot complete; cancel after release frees reservations
    const po2 = await post(s, '/production-orders', {
      companyId, catalogItemId: fg.id, qtyPlanned: 5, warehouseId: wh.id, plan: true,
    }).expect(201);
    expect(po2.body.status).toBe('PLANNED');
    await post(s, `/production-orders/${po2.body.id}/release`).expect(201);
    expect((await balance(raw.id, wh.id)).reserved).toBe(10);
    await post(s, `/production-orders/${po2.body.id}/start`).expect(201);
    await post(s, `/production-orders/${po2.body.id}/pause`).expect(201);
    await post(s, `/production-orders/${po2.body.id}/resume`).expect(201);
    await post(s, `/production-orders/${po2.body.id}/complete`).expect(400);
    const cancelled = await post(s, `/production-orders/${po2.body.id}/cancel`, { reason: 'test' }).expect(201);
    expect(cancelled.body.status).toBe('CANCELLED');
    expect((await balance(raw.id, wh.id)).reserved).toBe(0);

    // release fails on insufficient stock (all or nothing)
    const po3 = await post(s, '/production-orders', {
      companyId, catalogItemId: fg.id, qtyPlanned: 1000, warehouseId: wh.id, plan: true,
    }).expect(201);
    await post(s, `/production-orders/${po3.body.id}/release`).expect(409);
    expect((await balance(raw.id, wh.id)).reserved).toBe(0);
    await post(s, `/production-orders/${po3.body.id}/cancel`).expect(201);

    // ---- MRP: open sales order (7) + forecast (93) => FG gross 100
    const customer = await prisma.businessPartner.findFirstOrThrow({ where: { organizationId: orgId, isCustomer: true } });
    const so = await prisma.salesOrder.create({
      data: {
        organizationId: orgId, companyId, partnerId: customer.id, number: `T-SO-${tag}`, status: 'CONFIRMED',
        items: {
          create: [{
            lineNumber: 1, catalogItemId: fg.id, itemCode: fg.code, itemName: fg.name, itemType: 'PRODUCT',
            unitCode: 'UN', quantity: 7, unitPrice: 20, lineTotal: 140,
          }],
        },
      },
    });
    const run = await post(s, '/mrp/runs', {
      companyId, warehouseId: wh.id,
      forecast: [{ catalogItemId: fg.id, quantity: 93 }],
      lotRules: [{ catalogItemId: raw.id, multiple: 30 }],
    }).expect(201);
    const reqFg = run.body.requirements.find((r: { catalogItemId: string }) => r.catalogItemId === fg.id);
    expect(Number(reqFg.qtyGross)).toBe(100);
    expect(Number(reqFg.qtyOnHand)).toBe(4);
    expect(Number(reqFg.qtyNet)).toBe(96);
    const sugFg = run.body.suggestions.find((x: { catalogItemId: string }) => x.catalogItemId === fg.id);
    expect(sugFg.kind).toBe('PRODUCE');
    expect(Number(sugFg.quantity)).toBe(96);
    // RAW: demand 2*96=192, on hand 94 => net 98 => rounded to multiple of 30 => 120
    const sugRaw = run.body.suggestions.find((x: { catalogItemId: string }) => x.catalogItemId === raw.id);
    expect(sugRaw.kind).toBe('PURCHASE');
    expect(Number(sugRaw.quantity)).toBe(120);
    expect(sugRaw.status).toBe('OPEN');
    // MRP never executes anything by itself
    expect(await prisma.productionOrder.count({ where: { organizationId: orgId, demandSourceId: sugFg.id } })).toBe(0);

    // suggestions flow: convert requires approval
    await post(s, `/mrp/suggestions/${sugFg.id}/convert`).expect(400);
    await post(s, `/mrp/suggestions/${sugFg.id}/approve`).expect(201);
    const conv = await post(s, `/mrp/suggestions/${sugFg.id}/convert`).expect(201);
    expect(conv.body.document.type).toBe('PRODUCTION_ORDER');
    await post(s, `/mrp/suggestions/${sugFg.id}/convert`).expect(400);
    await post(s, `/mrp/suggestions/${sugRaw.id}/approve`).expect(201);
    const convPr = await post(s, `/mrp/suggestions/${sugRaw.id}/convert`).expect(201);
    expect(convPr.body.document.type).toBe('PURCHASE_REQUEST');
    const pr = await prisma.purchaseRequest.findUniqueOrThrow({
      where: { id: convPr.body.document.id }, include: { items: true },
    });
    expect(Number(pr.items[0].quantity)).toBe(120);

    // second run counts the approved/converted supply instead of suggesting again
    const run2 = await post(s, '/mrp/runs', { companyId, warehouseId: wh.id, forecast: [{ catalogItemId: fg.id, quantity: 93 }] }).expect(201);
    expect(run2.body.suggestions.filter((x: { catalogItemId: string }) => x.catalogItemId === fg.id)).toHaveLength(0);
    const oldRun = await get(s, `/mrp/runs/${run.body.id}`).expect(200);
    expect(oldRun.body.stale).toBe(true);

    // reject path
    const rejectRun = await post(s, '/mrp/runs', { companyId, forecast: [{ catalogItemId: raw.id, quantity: 1000 }] }).expect(201);
    const toReject = rejectRun.body.suggestions.find((x: { catalogItemId: string }) => x.catalogItemId === raw.id);
    await post(s, `/mrp/suggestions/${toReject.id}/reject`).expect(201);
    await post(s, `/mrp/suggestions/${toReject.id}/approve`).expect(400);

    // dashboard / capacity / list smoke
    const dash = await get(s, '/production/dashboard').expect(200);
    expect(dash.body.completedOrders).toBeGreaterThanOrEqual(1);
    await get(s, '/production/capacity').expect(200);
    const list = await get(s, '/production-orders?pageSize=5').expect(200);
    expect(list.body.data.length).toBeGreaterThan(0);

    // ---- org isolation
    const beta = await login('admin@beta.local');
    await get(beta, `/boms/${bomId}`).expect(404);
    await get(beta, `/production-orders/${poId}`).expect(404);
    await get(beta, `/mrp/runs/${run.body.id}`).expect(404);
    await post(beta, `/mrp/suggestions/${sugRaw.id}/approve`).expect(404);
    await post(beta, `/production-orders/${poId}/cancel`).expect(404);
    await post(beta, `/boms/${bomId}/submit`).expect(404);
    const betaBoms = await get(beta, '/boms').expect(200);
    expect(betaBoms.body.data.find((b: { id: string }) => b.id === bomId)).toBeUndefined();
    const betaOrders = await get(beta, '/production-orders').expect(200);
    expect(betaOrders.body.data.find((o: { id: string }) => o.id === poId)).toBeUndefined();
    // cross-tenant references are rejected
    await post(beta, '/boms', {
      catalogItemId: fg.id, name: 'x', items: [{ componentItemId: raw.id, quantity: 1 }],
    }).expect(400);

    void so;
  }, 120_000);
});
