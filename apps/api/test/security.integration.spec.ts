/**
 * Integration/security tests against a live PostgreSQL.
 * Skipped automatically when DATABASE_URL is unreachable.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

const hasDb = !!process.env.DATABASE_URL;

(hasDb ? describe : describe.skip)('Security & multi-tenant integration', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    await app.init();
    prisma = app.get(PrismaService);
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      // mark suite skipped-like by closing
      await app.close();
      throw new Error('Database unavailable for integration tests');
    }
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  function extractCookies(res: request.Response) {
    const raw = res.headers['set-cookie'];
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    return list.map((c) => c.split(';')[0]).join('; ');
  }

  function csrfFrom(cookieHeader: string) {
    const match = /core_csrf=([^;]+)/.exec(cookieHeader);
    return match?.[1];
  }

  async function login(email: string, password = 'CoreAdmin!2024') {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(201);
    const cookies = extractCookies(res);
    return { res, cookies, csrf: csrfFrom(cookies) };
  }

  it('rejects unauthenticated access', async () => {
    await request(app.getHttpServer()).get('/api/v1/companies').expect(401);
  });

  it('logs in admin and returns session', async () => {
    const { res } = await login('admin@core.local');
    expect(res.body.user.email).toBe('admin@core.local');
    expect(res.body.user.permissions.length).toBeGreaterThan(0);
    expect(res.headers['set-cookie']).toBeDefined();
  });

  it('prevents viewer from creating companies', async () => {
    const { cookies, csrf } = await login('viewer@core.local');
    await request(app.getHttpServer())
      .post('/api/v1/companies')
      .set('Cookie', cookies)
      .set('x-csrf-token', csrf || '')
      .send({
        legalName: 'Hack LTDA',
        document: '99888777000166',
      })
      .expect(403);
  });

  it('blocks cross-tenant company reads', async () => {
    const beta = await login('admin@beta.local');
    const betaCompanies = await request(app.getHttpServer())
      .get('/api/v1/companies')
      .set('Cookie', beta.cookies)
      .expect(200);

    const acme = await login('admin@core.local');
    const acmeCompanies = await request(app.getHttpServer())
      .get('/api/v1/companies')
      .set('Cookie', acme.cookies)
      .expect(200);

    const betaIds = new Set(betaCompanies.body.data.map((c: { id: string }) => c.id));
    for (const c of acmeCompanies.body.data) {
      expect(betaIds.has(c.id)).toBe(false);
    }

    if (betaCompanies.body.data[0]) {
      await request(app.getHttpServer())
        .get(`/api/v1/companies/${betaCompanies.body.data[0].id}`)
        .set('Cookie', acme.cookies)
        .expect(404);
    }
  });

  it('revokes session on logout', async () => {
    const { cookies, csrf } = await login('admin@core.local');
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', cookies)
      .set('x-csrf-token', csrf || '')
      .expect(201);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', cookies)
      .expect(401);
  });

  it('password reset does not enumerate users', async () => {
    const known = await request(app.getHttpServer())
      .post('/api/v1/auth/password-reset/request')
      .send({ email: 'admin@core.local' })
      .expect(201);
    const unknown = await request(app.getHttpServer())
      .post('/api/v1/auth/password-reset/request')
      .send({ email: 'nobody@core.local' })
      .expect(201);
    expect(known.body.success).toBe(true);
    expect(unknown.body.success).toBe(true);
  });

  it('creates company and writes audit for admin', async () => {
    const { cookies, csrf } = await login('admin@core.local');
    const doc = `11${Date.now().toString().slice(-12)}`.slice(0, 14);
    const created = await request(app.getHttpServer())
      .post('/api/v1/companies')
      .set('Cookie', cookies)
      .set('x-csrf-token', csrf || '')
      .send({
        legalName: 'Empresa Teste Integração LTDA',
        tradeName: 'Teste Int',
        document: doc,
        city: 'Campinas',
        state: 'SP',
      })
      .expect(201);

    expect(created.body.id).toBeDefined();

    const audit = await request(app.getHttpServer())
      .get('/api/v1/audit')
      .set('Cookie', cookies)
      .expect(200);
    expect(audit.body.data.some((a: { action: string }) => a.action === 'company.create')).toBe(
      true,
    );
  });
});
