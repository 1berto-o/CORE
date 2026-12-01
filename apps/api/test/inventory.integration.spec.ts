import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';

const hasDb = !!process.env.DATABASE_URL;

(hasDb ? describe : describe.skip)('Inventory / Purchasing / Fulfillment integration', () => {
  let app: INestApplication;
  const password = 'CoreAdmin!2024';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: true } }));
    await app.init();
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

  it('purchase order receive updates stock; excess rejected; sales reserve/ship; transfer; inventory', async () => {
    const { cookie, csrf: token, body } = await login();
    const companyId = body.context.companyId;
    const branchId = body.context.branchId;

    const [nbRes, msRes] = await Promise.all([
      request(app.getHttpServer()).get('/api/v1/products?search=NB-14&pageSize=20').set('Cookie', cookie).expect(200),
      request(app.getHttpServer()).get('/api/v1/products?search=MS-01&pageSize=20').set('Cookie', cookie).expect(200),
    ]);
    const notebook = nbRes.body.data.find((p: { code: string }) => p.code === 'NB-14');
    const mouse = msRes.body.data.find((p: { code: string }) => p.code === 'MS-01');
    expect(notebook).toBeTruthy();
    expect(mouse).toBeTruthy();

    const suppliers = await request(app.getHttpServer())
      .get('/api/v1/suppliers')
      .set('Cookie', cookie)
      .expect(200);
    const supplier = suppliers.body.data[0];
    expect(supplier).toBeTruthy();

    const warehouses = await request(app.getHttpServer())
      .get('/api/v1/warehouses')
      .set('Cookie', cookie)
      .expect(200);
    const wh = warehouses.body.find((w: { code: string }) => w.code === 'WH-SP') || warehouses.body[0];
    const stg = wh.locations.find((l: { code: string }) => l.code === 'STG');
    expect(stg).toBeTruthy();

    const balBefore = await request(app.getHttpServer())
      .get('/api/v1/inventory/balances?pageSize=100')
      .set('Cookie', cookie)
      .expect(200);
    const nbBefore = balBefore.body.data.find((b: { catalogItemId: string }) => b.catalogItemId === notebook.id);
    const onHandBefore = Number(nbBefore?.onHand || 0);

    const poRes = await request(app.getHttpServer())
      .post('/api/v1/purchase-orders')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send({
        companyId,
        branchId,
        partnerId: supplier.id,
        items: [{ catalogItemId: notebook.id, quantity: 3, unitPrice: 2500 }],
        idempotencyKey: `it-po-${Date.now()}`,
      })
      .expect(201);

    const poId = poRes.body.id;
    await request(app.getHttpServer()).post(`/api/v1/purchase-orders/${poId}/submit`).set('Cookie', cookie).set('X-CSRF-Token', token).expect(201);
    await request(app.getHttpServer()).post(`/api/v1/purchase-orders/${poId}/approve`).set('Cookie', cookie).set('X-CSRF-Token', token).expect(201);
    await request(app.getHttpServer()).post(`/api/v1/purchase-orders/${poId}/send`).set('Cookie', cookie).set('X-CSRF-Token', token).expect(201);

    const poItemId = poRes.body.items[0].id;
    const grPartial = await request(app.getHttpServer())
      .post('/api/v1/goods-receipts')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send({
        purchaseOrderId: poId,
        warehouseId: wh.id,
        items: [{ purchaseOrderItemId: poItemId, locationId: stg.id, quantityReceived: 1 }],
        idempotencyKey: `it-gr-p-${Date.now()}`,
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/goods-receipts/${grPartial.body.id}/confirm`)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .expect(201);

    const poMid = await request(app.getHttpServer()).get(`/api/v1/purchase-orders/${poId}`).set('Cookie', cookie).expect(200);
    expect(poMid.body.status).toBe('PARTIALLY_RECEIVED');

    // excess receipt should fail
    await request(app.getHttpServer())
      .post('/api/v1/goods-receipts')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send({
        purchaseOrderId: poId,
        warehouseId: wh.id,
        items: [{ purchaseOrderItemId: poItemId, locationId: stg.id, quantityReceived: 99 }],
        idempotencyKey: `it-gr-x-${Date.now()}`,
      })
      .expect(400);

    const grRest = await request(app.getHttpServer())
      .post('/api/v1/goods-receipts')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send({
        purchaseOrderId: poId,
        warehouseId: wh.id,
        items: [{ purchaseOrderItemId: poItemId, locationId: stg.id, quantityReceived: 2 }],
        idempotencyKey: `it-gr-r-${Date.now()}`,
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/goods-receipts/${grRest.body.id}/confirm`)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .expect(201);

    const poDone = await request(app.getHttpServer()).get(`/api/v1/purchase-orders/${poId}`).set('Cookie', cookie).expect(200);
    expect(poDone.body.status).toBe('RECEIVED');

    const balAfter = await request(app.getHttpServer())
      .get('/api/v1/inventory/balances?pageSize=100')
      .set('Cookie', cookie)
      .expect(200);
    const nbAfter = balAfter.body.data.find((b: { catalogItemId: string }) => b.catalogItemId === notebook.id);
    expect(Number(nbAfter.onHand)).toBe(onHandBefore + 3);

    // Sales order confirm -> reserve -> ship
    const customers = await request(app.getHttpServer()).get('/api/v1/customers').set('Cookie', cookie).expect(200);
    const customer = customers.body.data[0];
    const so = await request(app.getHttpServer())
      .post('/api/v1/sales-orders')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send({
        companyId,
        branchId,
        partnerId: customer.id,
        items: [{ catalogItemId: mouse.id, quantity: 2 }],
        idempotencyKey: `it-so-${Date.now()}`,
      })
      .expect(201);
    await request(app.getHttpServer()).post(`/api/v1/sales-orders/${so.body.id}/submit`).set('Cookie', cookie).set('X-CSRF-Token', token).expect(201);
    await request(app.getHttpServer()).post(`/api/v1/sales-orders/${so.body.id}/approve`).set('Cookie', cookie).set('X-CSRF-Token', token).expect(201);
    await request(app.getHttpServer()).post(`/api/v1/sales-orders/${so.body.id}/confirm`).set('Cookie', cookie).set('X-CSRF-Token', token).expect(201);

    const reservations = await request(app.getHttpServer())
      .get('/api/v1/stock-reservations?pageSize=50')
      .set('Cookie', cookie)
      .expect(200);
    const resForOrder = reservations.body.data.filter((r: { salesOrderId: string }) => r.salesOrderId === so.body.id);
    expect(resForOrder.length).toBeGreaterThan(0);
    expect(resForOrder[0].status).toBe('ACTIVE');

    const pick = await request(app.getHttpServer())
      .post('/api/v1/pick-lists')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send({ salesOrderId: so.body.id, warehouseId: wh.id, idempotencyKey: `it-pick-${Date.now()}` })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/pick-lists/${pick.body.id}/complete`)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send({ items: [{ catalogItemId: mouse.id, quantityPicked: 2 }] })
      .expect(201);

    const ship = await request(app.getHttpServer())
      .post('/api/v1/shipments')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send({
        salesOrderId: so.body.id,
        warehouseId: wh.id,
        pickListId: pick.body.id,
        items: [{ catalogItemId: mouse.id, quantity: 2 }],
        idempotencyKey: `it-ship-${Date.now()}`,
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/shipments/${ship.body.id}/confirm`)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .expect(201);

    const soDone = await request(app.getHttpServer()).get(`/api/v1/sales-orders/${so.body.id}`).set('Cookie', cookie).expect(200);
    expect(soDone.body.status).toBe('COMPLETED');

    // Transfer SP -> RJ if second warehouse exists
    const whRJ = warehouses.body.find((w: { code: string }) => w.code === 'WH-RJ');
    if (whRJ && mouse) {
      const tr = await request(app.getHttpServer())
        .post('/api/v1/stock-transfers')
        .set('Cookie', cookie)
        .set('X-CSRF-Token', token)
        .send({
          companyId,
          fromWarehouseId: wh.id,
          toWarehouseId: whRJ.id,
          items: [{ catalogItemId: mouse.id, quantity: 1 }],
          idempotencyKey: `it-tr-${Date.now()}`,
        })
        .expect(201);
      await request(app.getHttpServer()).post(`/api/v1/stock-transfers/${tr.body.id}/submit`).set('Cookie', cookie).set('X-CSRF-Token', token).expect(201);
      await request(app.getHttpServer()).post(`/api/v1/stock-transfers/${tr.body.id}/approve`).set('Cookie', cookie).set('X-CSRF-Token', token).expect(201);
      await request(app.getHttpServer()).post(`/api/v1/stock-transfers/${tr.body.id}/dispatch`).set('Cookie', cookie).set('X-CSRF-Token', token).expect(201);
      await request(app.getHttpServer()).post(`/api/v1/stock-transfers/${tr.body.id}/receive`).set('Cookie', cookie).set('X-CSRF-Token', token).expect(201);
      const trDone = await request(app.getHttpServer()).get(`/api/v1/stock-transfers/${tr.body.id}`).set('Cookie', cookie).expect(200);
      expect(trDone.body.status).toBe('RECEIVED');
    }

    // Inventory count with variance
    const count = await request(app.getHttpServer())
      .post('/api/v1/inventory-counts')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send({
        companyId,
        warehouseId: wh.id,
        items: [{ catalogItemId: notebook.id, locationId: stg.id, countedQty: onHandBefore + 3 + 1, reason: 'Ajuste inventário teste' }],
        idempotencyKey: `it-inv-${Date.now()}`,
      })
      .expect(201);
    await request(app.getHttpServer()).post(`/api/v1/inventory-counts/${count.body.id}/submit`).set('Cookie', cookie).set('X-CSRF-Token', token).expect(201);
    await request(app.getHttpServer()).post(`/api/v1/inventory-counts/${count.body.id}/approve`).set('Cookie', cookie).set('X-CSRF-Token', token).expect(201);
    const countDone = await request(app.getHttpServer()).get(`/api/v1/inventory-counts/${count.body.id}`).set('Cookie', cookie).expect(200);
    expect(countDone.body.status).toBe('APPROVED');

    // security: viewer cannot create PO
    const viewer = await login('viewer@core.local');
    await request(app.getHttpServer())
      .post('/api/v1/purchase-orders')
      .set('Cookie', viewer.cookie)
      .set('X-CSRF-Token', viewer.csrf)
      .send({
        companyId,
        partnerId: supplier.id,
        items: [{ catalogItemId: notebook.id, quantity: 1, unitPrice: 1 }],
        idempotencyKey: `it-po-viewer-${Date.now()}`,
      })
      .expect(403);

    // unauthenticated
    await request(app.getHttpServer()).get('/api/v1/inventory/dashboard').expect(401);
  });
});
