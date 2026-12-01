import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { FinanceRecognitionService } from '../src/modules/finance/finance-recognition.service';
import { PrismaService } from '../src/prisma/prisma.service';

const hasDb = !!process.env.DATABASE_URL;

(hasDb ? describe : describe.skip)('Finance integration', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let recognition: FinanceRecognitionService;
  const password = 'CoreAdmin!2024';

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
    recognition = app.get(FinanceRecognitionService);
  });

  afterAll(async () => {
    await app.close();
  });

  function cookiesOf(res: request.Response) {
    const raw = res.headers['set-cookie'];
    return Array.isArray(raw) ? raw.map((c) => c.split(';')[0]).join('; ') : '';
  }

  function csrf(cookie: string) {
    const m = /core_csrf=([^;]+)/.exec(cookie);
    return m?.[1] || '';
  }

  async function login(email = 'admin@core.local') {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(201);
    const cookie = cookiesOf(res);
    return { cookie, csrf: csrf(cookie), body: res.body };
  }

  it('AP recognition from goods receipt, payment partial/total, reverse, idempotent reprocess', async () => {
    const { cookie, csrf: token, body } = await login();
    const companyId = body.context.companyId as string;

    const products = await request(app.getHttpServer())
      .get('/api/v1/products?pageSize=100')
      .set('Cookie', cookie)
      .expect(200);
    const notebook = products.body.data.find((p: { code: string }) => p.code === 'NB-14');
    expect(notebook).toBeTruthy();

    const suppliers = await request(app.getHttpServer()).get('/api/v1/suppliers').set('Cookie', cookie).expect(200);
    const supplier = suppliers.body.data[0];

    const warehouses = await request(app.getHttpServer()).get('/api/v1/warehouses').set('Cookie', cookie).expect(200);
    const wh = warehouses.body.find((w: { code: string }) => w.code === 'WH-SP') || warehouses.body[0];
    const stg = wh.locations.find((l: { code: string }) => l.code === 'STG');

    const accounts = await request(app.getHttpServer())
      .get('/api/v1/finance-accounts')
      .set('Cookie', cookie)
      .expect(200);
    const bank = accounts.body.find((a: { code: string }) => a.code === 'BB-01') || accounts.body[0];
    expect(bank).toBeTruthy();

    const poRes = await request(app.getHttpServer())
      .post('/api/v1/purchase-orders')
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({
        companyId,
        branchId: body.context.branchId,
        partnerId: supplier.id,
        items: [{ catalogItemId: notebook.id, quantity: 1, unitPrice: 1000 }],
        idempotencyKey: `fin-po-${Date.now()}`,
      })
      .expect(201);

    const poId = poRes.body.id as string;
    await request(app.getHttpServer())
      .post(`/api/v1/purchase-orders/${poId}/submit`)
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({})
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/purchase-orders/${poId}/approve`)
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({})
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/purchase-orders/${poId}/send`)
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({})
      .expect(201);

    // Approved PO must NOT create payables
    const beforePay = await prisma.payable.count({ where: { purchaseOrderId: poId } });
    expect(beforePay).toBe(0);

    const grRes = await request(app.getHttpServer())
      .post('/api/v1/goods-receipts')
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({
        purchaseOrderId: poId,
        warehouseId: wh.id,
        items: [
          {
            purchaseOrderItemId: poRes.body.items[0].id,
            locationId: stg.id,
            quantityReceived: 1,
          },
        ],
        idempotencyKey: `fin-gr-${Date.now()}`,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/goods-receipts/${grRes.body.id}/confirm`)
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({})
      .expect(201);

    const r1 = await recognition.recognizePayableFromGoodsReceipt(grRes.body.id);
    expect(r1.skipped).toBe(false);
    const r2 = await recognition.recognizePayableFromGoodsReceipt(grRes.body.id);
    expect(r2.skipped).toBe(true);

    const payables = await request(app.getHttpServer())
      .get('/api/v1/payables?pageSize=50')
      .set('Cookie', cookie)
      .expect(200);
    const created = payables.body.data.filter((p: { goodsReceiptId?: string }) => p.goodsReceiptId === grRes.body.id);
    expect(created.length).toBeGreaterThanOrEqual(1);
    const title = created[0];
    expect(Number(title.openAmount)).toBe(1000);

    // Partial payment 400
    const payPartial = await request(app.getHttpServer())
      .post('/api/v1/finance-settlements/payments')
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({
        companyId,
        financeAccountId: bank.id,
        kind: 'PAYMENT',
        totalAmount: 400,
        allocations: [{ payableId: title.id, amount: 400 }],
        idempotencyKey: `fin-pay-part-${Date.now()}`,
      })
      .expect(201);
    expect(Number(payPartial.body.allocatedAmount)).toBe(400);

    const afterPartial = await request(app.getHttpServer())
      .get(`/api/v1/payables/${title.id}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(Number(afterPartial.body.openAmount)).toBe(600);
    expect(afterPartial.body.status).toBe('PARTIAL');

    // Over-allocate rejected
    await request(app.getHttpServer())
      .post('/api/v1/finance-settlements/payments')
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({
        companyId,
        financeAccountId: bank.id,
        kind: 'PAYMENT',
        totalAmount: 9999,
        allocations: [{ payableId: title.id, amount: 9999 }],
        idempotencyKey: `fin-pay-over-${Date.now()}`,
      })
      .expect(409);

    // Settle remainder
    const payFull = await request(app.getHttpServer())
      .post('/api/v1/finance-settlements/payments')
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({
        companyId,
        financeAccountId: bank.id,
        kind: 'PAYMENT',
        totalAmount: 600,
        allocations: [{ payableId: title.id, amount: 600 }],
        idempotencyKey: `fin-pay-full-${Date.now()}`,
      })
      .expect(201);

    const settled = await request(app.getHttpServer())
      .get(`/api/v1/payables/${title.id}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(settled.body.status).toBe('SETTLED');
    expect(Number(settled.body.openAmount)).toBe(0);

    // Reverse last settlement
    await request(app.getHttpServer())
      .post(`/api/v1/finance-settlements/${payFull.body.id}/reverse`)
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({ reason: 'teste estorno' })
      .expect(201);

    const afterRev = await request(app.getHttpServer())
      .get(`/api/v1/payables/${title.id}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(Number(afterRev.body.openAmount)).toBe(600);

    // Duplicate reverse rejected
    await request(app.getHttpServer())
      .post(`/api/v1/finance-settlements/${payFull.body.id}/reverse`)
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({ reason: 'dup' })
      .expect(409);

    const dash = await request(app.getHttpServer())
      .get('/api/v1/finance/dashboard')
      .set('Cookie', cookie)
      .expect(200);
    expect(dash.body.cashBalance).toBeDefined();

    // Isolation: beta admin cannot see ACME payable
    const beta = await login('admin@beta.local');
    await request(app.getHttpServer())
      .get(`/api/v1/payables/${title.id}`)
      .set('Cookie', beta.cookie)
      .expect(404);
  });

  it('AR recognition from shipment + receipt + transfer + ledger consistency', async () => {
    const { cookie, csrf: token, body } = await login();
    const companyId = body.context.companyId as string;

    const products = await request(app.getHttpServer())
      .get('/api/v1/products?pageSize=100')
      .set('Cookie', cookie)
      .expect(200);
    const mouse = products.body.data.find((p: { code: string }) => p.code === 'MS-01');
    expect(mouse).toBeTruthy();

    const customers = await request(app.getHttpServer()).get('/api/v1/customers').set('Cookie', cookie).expect(200);
    const customer = customers.body.data[0];

    const warehouses = await request(app.getHttpServer()).get('/api/v1/warehouses').set('Cookie', cookie).expect(200);
    const wh = warehouses.body.find((w: { code: string }) => w.code === 'WH-SP') || warehouses.body[0];

    const accounts = await request(app.getHttpServer())
      .get('/api/v1/finance-accounts')
      .set('Cookie', cookie)
      .expect(200);
    const cash = accounts.body.find((a: { code: string }) => a.code === 'CX-01') || accounts.body[0];
    const bank = accounts.body.find((a: { code: string }) => a.code === 'BB-01') || accounts.body[1] || cash;

    const so = await request(app.getHttpServer())
      .post('/api/v1/sales-orders')
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({
        companyId,
        branchId: body.context.branchId,
        partnerId: customer.id,
        items: [{ catalogItemId: mouse.id, quantity: 2, unitPrice: 50 }],
        idempotencyKey: `fin-so-${Date.now()}`,
      })
      .expect(201);

    await request(app.getHttpServer()).post(`/api/v1/sales-orders/${so.body.id}/submit`).set('Cookie', cookie).set('x-csrf-token', token).expect(201);
    await request(app.getHttpServer()).post(`/api/v1/sales-orders/${so.body.id}/approve`).set('Cookie', cookie).set('x-csrf-token', token).expect(201);
    await request(app.getHttpServer()).post(`/api/v1/sales-orders/${so.body.id}/confirm`).set('Cookie', cookie).set('x-csrf-token', token).expect(201);

    const pick = await request(app.getHttpServer())
      .post('/api/v1/pick-lists')
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({ salesOrderId: so.body.id, warehouseId: wh.id, idempotencyKey: `fin-pick-${Date.now()}` })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/pick-lists/${pick.body.id}/complete`)
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({ items: [{ catalogItemId: mouse.id, quantityPicked: 2 }] })
      .expect(201);

    const shipment = await request(app.getHttpServer())
      .post('/api/v1/shipments')
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({
        salesOrderId: so.body.id,
        pickListId: pick.body.id,
        warehouseId: wh.id,
        items: [{ catalogItemId: mouse.id, quantity: 2 }],
        idempotencyKey: `fin-shp-${Date.now()}`,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/shipments/${shipment.body.id}/confirm`)
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({})
      .expect(201);

    const a1 = await recognition.recognizeReceivableFromShipment(shipment.body.id);
    expect(a1.skipped).toBe(false);
    const a2 = await recognition.recognizeReceivableFromShipment(shipment.body.id);
    expect(a2.skipped).toBe(true);

    const recvList = await request(app.getHttpServer())
      .get('/api/v1/receivables?pageSize=50')
      .set('Cookie', cookie)
      .expect(200);
    const recv = recvList.body.data.find((r: { shipmentId?: string }) => r.shipmentId === shipment.body.id);
    expect(recv).toBeTruthy();
    expect(Number(recv.openAmount)).toBe(100);

    await request(app.getHttpServer())
      .post('/api/v1/finance-settlements/receipts')
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({
        companyId,
        financeAccountId: cash.id,
        kind: 'RECEIPT',
        totalAmount: 100,
        allocations: [{ receivableId: recv.id, amount: 100 }],
        idempotencyKey: `fin-rec-${Date.now()}`,
      })
      .expect(201);

    const balBefore = Number(bank.currentBalance);
    await request(app.getHttpServer())
      .post('/api/v1/finance-transfers')
      .set('Cookie', cookie)
      .set('x-csrf-token', token)
      .send({
        companyId,
        fromAccountId: bank.id,
        toAccountId: cash.id,
        amount: 10,
        idempotencyKey: `fin-tf-${Date.now()}`,
      })
      .expect(201);

    const bankAfter = await request(app.getHttpServer())
      .get('/api/v1/finance-accounts')
      .set('Cookie', cookie)
      .expect(200);
    const bankRow = bankAfter.body.find((a: { id: string }) => a.id === bank.id);
    expect(Number(bankRow.currentBalance)).toBe(balBefore - 10);

    const moves = await request(app.getHttpServer())
      .get(`/api/v1/finance-movements?accountId=${bank.id}&pageSize=20`)
      .set('Cookie', cookie)
      .expect(200);
    expect(moves.body.data.length).toBeGreaterThan(0);

    // Viewer cannot pay
    const viewer = await login('viewer@core.local');
    await request(app.getHttpServer())
      .post('/api/v1/finance-settlements/payments')
      .set('Cookie', viewer.cookie)
      .set('x-csrf-token', viewer.csrf)
      .send({
        companyId,
        financeAccountId: bank.id,
        kind: 'PAYMENT',
        totalAmount: 1,
        allocations: [],
        idempotencyKey: `fin-deny-${Date.now()}`,
      })
      .expect(403);
  });
});
