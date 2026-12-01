import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { StockLedgerService } from '../src/common/inventory/stock-ledger.service';
import { PrismaService } from '../src/prisma/prisma.service';

const hasDb = !!process.env.DATABASE_URL;

(hasDb ? describe : describe.skip)('Inventory concurrency', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let ledger: StockLedgerService;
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
    ledger = app.get(StockLedgerService);
  });

  afterAll(async () => {
    await app.close();
  });

  function cookiesOf(res: request.Response) {
    const raw = res.headers['set-cookie'];
    return Array.isArray(raw) ? raw.map((c) => c.split(';')[0]).join('; ') : '';
  }

  async function login() {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@core.local', password })
      .expect(201);
    return { cookie: cookiesOf(res), body: res.body };
  }

  it('concurrent reserve movements cannot create negative available stock', async () => {
    const { cookie, body } = await login();
    const organizationId = body.context.organizationId as string;
    const companyId = body.context.companyId as string;

    const products = await request(app.getHttpServer())
      .get('/api/v1/products?search=MS-01&pageSize=20')
      .set('Cookie', cookie)
      .expect(200);
    const mouse = products.body.data.find((p: { code: string }) => p.code === 'MS-01');
    expect(mouse).toBeTruthy();

    const warehouses = await request(app.getHttpServer()).get('/api/v1/warehouses').set('Cookie', cookie).expect(200);
    const wh = warehouses.body.find((w: { code: string }) => w.code === 'WH-SP') || warehouses.body[0];
    const stg = wh.locations.find((l: { code: string }) => l.code === 'STG');

    const bal = await prisma.stockBalance.findUnique({
      where: {
        warehouseId_locationId_catalogItemId: {
          warehouseId: wh.id,
          locationId: stg.id,
          catalogItemId: mouse.id,
        },
      },
    });
    expect(bal).toBeTruthy();
    const available = Number(bal!.onHand) - Number(bal!.reserved) - Number(bal!.blocked);
    expect(available).toBeGreaterThan(0);

    const stamp = Date.now();
    const attempts = available + 8;
    const results = await Promise.all(
      Array.from({ length: attempts }, (_, i) =>
        prisma
          .$transaction(async (tx) => {
            await ledger.applyMovement(tx, {
              organizationId,
              companyId,
              warehouseId: wh.id,
              locationId: stg.id,
              catalogItemId: mouse.id,
              type: 'RESERVE',
              quantity: 1,
              sourceDocType: 'CONCURRENCY_TEST',
              sourceDocId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
              actorUserId: body.user.id,
              idempotencyKey: `conc-ledger-${stamp}-${i}`,
              delta: { reserved: 1 },
            });
          })
          .then(() => ({ ok: true as const }))
          .catch((err: Error) => ({ ok: false as const, message: err.message })),
      ),
    );

    const ok = results.filter((r) => r.ok).length;
    const fail = results.filter((r) => !r.ok).length;
    expect(ok).toBeLessThanOrEqual(available);
    expect(fail).toBeGreaterThan(0);
    expect(ok + fail).toBe(attempts);

    const after = await prisma.stockBalance.findUnique({
      where: {
        warehouseId_locationId_catalogItemId: {
          warehouseId: wh.id,
          locationId: stg.id,
          catalogItemId: mouse.id,
        },
      },
    });
    expect(after).toBeTruthy();
    expect(Number(after!.onHand)).toBeGreaterThanOrEqual(0);
    expect(Number(after!.reserved)).toBeLessThanOrEqual(Number(after!.onHand));
    expect(Number(after!.onHand) - Number(after!.reserved) - Number(after!.blocked)).toBeGreaterThanOrEqual(0);

    // Release reserved qty from this test to leave DB usable
    if (ok > 0) {
      await prisma.$transaction(async (tx) => {
        await ledger.applyMovement(tx, {
          organizationId,
          companyId,
          warehouseId: wh.id,
          locationId: stg.id,
          catalogItemId: mouse.id,
          type: 'RELEASE',
          quantity: ok,
          sourceDocType: 'CONCURRENCY_TEST',
          sourceDocId: '00000000-0000-4000-8000-ffffffffffff',
          actorUserId: body.user.id,
          idempotencyKey: `conc-release-${stamp}`,
          delta: { reserved: -ok },
        });
      });
    }
  });
});
