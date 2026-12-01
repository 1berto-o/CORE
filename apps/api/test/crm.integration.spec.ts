import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

const hasDb = !!process.env.DATABASE_URL;

(hasDb ? describe : describe.skip)('CRM domain integration', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
    prisma = app.get(PrismaService);
    await prisma.$queryRaw`SELECT 1`;
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  function cookiesOf(res: request.Response) {
    const raw = res.headers['set-cookie'];
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    return list.map((c) => c.split(';')[0]).join('; ');
  }
  function csrf(cookieHeader: string) {
    return /core_csrf=([^;]+)/.exec(cookieHeader)?.[1] || '';
  }

  async function login(email: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'CoreAdmin!2024' })
      .expect(201);
    const cookies = cookiesOf(res);
    return { res, cookies, csrf: csrf(cookies), body: res.body };
  }

  it('returns 401 without auth on CRM dashboard', async () => {
    await request(app.getHttpServer()).get('/api/v1/crm/dashboard').expect(401);
  });

  it('runs lead → qualify → opportunity → activity → convert → win → quotation flow', async () => {
    const { cookies, csrf: token, body } = await login('admin@core.local');
    const companyId = body.context.companyId as string;
    expect(companyId).toBeTruthy();

    const lead = await request(app.getHttpServer())
      .post('/api/v1/crm/leads')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        personType: 'ORGANIZATION',
        name: 'Prospect CRM IT',
        companyName: 'Prospect CRM IT',
        document: '34028316000103',
        email: 'prospect@example.com',
        source: 'integration',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/crm/leads/${lead.body.id}/qualify`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ result: 'QUALIFIED', score: 80, interest: 'Produtos' })
      .expect(201);

    const pipelines = await request(app.getHttpServer())
      .get('/api/v1/crm/pipelines')
      .set('Cookie', cookies)
      .expect(200);
    const pipeline = pipelines.body.find((p: { isDefault: boolean }) => p.isDefault) || pipelines.body[0];
    expect(pipeline?.stages?.length).toBeGreaterThan(0);

    const items = await request(app.getHttpServer())
      .get('/api/v1/catalog-items?pageSize=5')
      .set('Cookie', cookies)
      .expect(200);
    const catalogItemId = items.body.data[0]?.id;
    expect(catalogItemId).toBeTruthy();

    const convertLead = await request(app.getHttpServer())
      .post(`/api/v1/crm/leads/${lead.body.id}/convert-partner`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({})
      .expect(201);
    const partnerId = convertLead.body.partnerId;
    expect(partnerId).toBeTruthy();

    const duplicateConvert = await request(app.getHttpServer())
      .post(`/api/v1/crm/leads/${lead.body.id}/convert-partner`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({})
      .expect(409);

    const initialStage = pipeline.stages.find((s: { isInitial: boolean }) => s.isInitial) || pipeline.stages[0];
    const nextStage = pipeline.stages.find((s: { sequence: number }) => s.sequence > initialStage.sequence);

    const opp = await request(app.getHttpServer())
      .post('/api/v1/crm/opportunities')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        companyId,
        title: 'Oportunidade integração CRM',
        partnerId,
        leadId: lead.body.id,
        pipelineId: pipeline.id,
        stageId: initialStage.id,
        items: [{ catalogItemId, quantity: 1 }],
      })
      .expect(201);

    if (nextStage) {
      await request(app.getHttpServer())
        .post(`/api/v1/crm/opportunities/${opp.body.id}/move-stage`)
        .set('Cookie', cookies)
        .set('x-csrf-token', token)
        .send({ stageId: nextStage.id, note: 'Avanço teste' })
        .expect(201);
    }

    const activity = await request(app.getHttpServer())
      .post('/api/v1/crm/activities')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        companyId,
        type: 'CALL',
        title: 'Ligar para prospect',
        opportunityId: opp.body.id,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/crm/activities/${activity.body.id}/complete`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ result: 'Cliente receptivo' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/crm/opportunities/${opp.body.id}/win`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({})
      .expect(201);

    const quoteKey = `crm-it-quote-${Date.now()}`;
    const converted = await request(app.getHttpServer())
      .post(`/api/v1/crm/opportunities/${opp.body.id}/convert-to-quotation`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ companyId, idempotencyKey: quoteKey })
      .expect(201);
    expect(converted.body.quotation?.id).toBeTruthy();

    await request(app.getHttpServer())
      .post(`/api/v1/crm/opportunities/${opp.body.id}/convert-to-quotation`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ companyId, idempotencyKey: quoteKey })
      .expect(409);

    await request(app.getHttpServer())
      .get('/api/v1/crm/reports/summary')
      .set('Cookie', cookies)
      .expect(200);

    expect(duplicateConvert.body).toBeDefined();
  });
});