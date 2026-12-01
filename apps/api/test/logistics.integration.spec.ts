import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

const hasDb = !!process.env.DATABASE_URL;

(hasDb ? describe : describe.skip)('Logistics integration (Exec 06)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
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

  it('carrier, freight quote, load duplicate guard, reverse inspect close', async () => {
    const s = await login();
    const orgId = s.body.context.organizationId as string;
    const companyId = s.body.context.companyId as string;
    const suffix = Date.now().toString(36).slice(-6).toUpperCase();

    const partner = await prisma.businessPartner.findFirstOrThrow({
      where: { organizationId: orgId, isSupplier: true, deletedAt: null },
    });

    const carrierRes = await post(s, '/carriers', {
      partnerId: partner.id,
      code: `CAR-${suffix}`,
      name: `Carrier ${suffix}`,
      ownership: 'THIRD_PARTY',
      leadTimeDays: 1,
    }).expect(201);
    const carrierId = carrierRes.body.id as string;

    const tableRes = await post(s, '/freight-tables', {
      carrierId,
      code: `FT-${suffix}`,
      name: `Tabela ${suffix}`,
      validFrom: new Date().toISOString().slice(0, 10),
      lines: [
        {
          originRegion: 'SP',
          destRegion: 'RJ',
          weightFromKg: 0,
          weightToKg: 1000,
          volumeFromM3: 0,
          volumeToM3: 100,
          fixedAmount: 40,
          perKgAmount: 1.5,
          perM3Amount: 5,
          adValoremPct: 0,
          minAmount: 50,
          leadTimeDays: 2,
        },
      ],
    }).expect(201);
    await post(s, `/freight-tables/${tableRes.body.id}/activate`).expect(201);

    const quote = await post(s, '/freight-quotes', {
      originRegion: 'SP',
      destRegion: 'RJ',
      weightKg: 20,
      volumeM3: 1,
      goodsValue: 0,
    }).expect(201);
    expect(quote.body.options?.length).toBeGreaterThan(0);
    expect(Number(quote.body.options[0].amount)).toBeGreaterThanOrEqual(75);

    const vehicle = await post(s, '/vehicles', {
      code: `VH-${suffix}`,
      plate: `T${suffix.slice(0, 6)}`,
      category: 'VUC',
      maxWeightKg: 50,
      maxVolumeM3: 5,
    }).expect(201);

    const driver = await post(s, '/drivers', {
      code: `DR-${suffix}`,
      name: `Driver ${suffix}`,
      licenseNumber: 'CNH123',
      licenseCategory: 'B',
    }).expect(201);

    // Always create a fresh shipment so prior loads in the shared DB cannot trip the unique allocation guard.
    const so = await prisma.salesOrder.findFirstOrThrow({
      where: { organizationId: orgId, companyId },
    });
    const whShip = await prisma.warehouse.findFirstOrThrow({ where: { organizationId: orgId, companyId } });
    const shipment = await prisma.shipment.create({
      data: {
        organizationId: orgId,
        companyId,
        salesOrderId: so.id,
        warehouseId: whShip.id,
        number: `EXP-L${suffix}`,
        status: 'CONFIRMED',
        confirmedAt: new Date(),
      },
    });

    await post(s, '/loads', {
      carrierId,
      vehicleId: vehicle.body.id,
      driverId: driver.body.id,
      originLabel: 'SP',
      destLabel: 'RJ',
      freightQuoted: 75,
      freightContracted: 75,
      shipments: [{ shipmentId: shipment.id, weightKg: 20, volumeM3: 1 }],
      idempotencyKey: `load-${suffix}`,
    }).expect(201);

    const dup = await post(s, '/loads', {
      carrierId,
      vehicleId: vehicle.body.id,
      driverId: driver.body.id,
      shipments: [{ shipmentId: shipment.id, weightKg: 20, volumeM3: 1 }],
    });
    expect([400, 409]).toContain(dup.status);

    const wh = await prisma.warehouse.findFirstOrThrow({ where: { organizationId: orgId, companyId } });
    const item = await prisma.catalogItem.findFirstOrThrow({
      where: { organizationId: orgId, type: 'PRODUCT', deletedAt: null },
    });

    const rev = await post(s, '/reverse-logistics', {
      reason: 'Cliente recusou',
      warehouseId: wh.id,
      items: [{ catalogItemId: item.id, itemCode: item.code, itemName: item.name, quantity: 1 }],
      idempotencyKey: `rev-${suffix}`,
    }).expect(201);

    await post(s, `/reverse-logistics/${rev.body.id}/submit`).expect(201);
    await post(s, `/reverse-logistics/${rev.body.id}/approve`).expect(201);
    await post(s, `/reverse-logistics/${rev.body.id}/receive`).expect(201);
    await post(s, `/reverse-logistics/${rev.body.id}/receive`).expect(201);
    const closed = await post(s, `/reverse-logistics/${rev.body.id}/inspect-close`, {
      items: [{ itemId: rev.body.items[0].id, disposition: 'REINTEGRATE', qtyReceived: 1 }],
    }).expect(201);
    expect(closed.body.status).toBe('CLOSED');

    const dash = await get(s, '/logistics/dashboard').expect(200);
    expect(dash.body).toHaveProperty('pendingLoads');
  });

  it('rejects logistics without auth', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/logistics/dashboard');
    expect(res.status).toBe(401);
  });
});
