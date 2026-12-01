import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

const hasDb = !!process.env.DATABASE_URL;

(hasDb ? describe : describe.skip)('Projects & Contracts domain integration', () => {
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

  it('returns 401 without auth on projects and contracts dashboards', async () => {
    await request(app.getHttpServer()).get('/api/v1/projects/dashboard').expect(401);
    await request(app.getHttpServer()).get('/api/v1/contracts/dashboard').expect(401);
  });

  it('runs project lifecycle with WBS, task dependency cycle guard, timesheet and budget', async () => {
    const { cookies, csrf: token, body } = await login('admin@core.local');
    const companyId = body.context.companyId as string;
    expect(companyId).toBeTruthy();

    const portfolio = await request(app.getHttpServer())
      .post('/api/v1/projects/portfolios')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ code: `PF-${Date.now()}`, name: 'Portfólio IT' })
      .expect(201);

    const project = await request(app.getHttpServer())
      .post('/api/v1/projects')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        name: 'Projeto Integração',
        portfolioId: portfolio.body.id,
        plannedStartDate: '2026-01-01',
        plannedEndDate: '2026-06-30',
        budgetAmount: 10000,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/projects/${project.body.id}/transition`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ toStatus: 'PLANNING' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/projects/${project.body.id}/transition`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ toStatus: 'APPROVED' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/projects/${project.body.id}/transition`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ toStatus: 'IN_PROGRESS' })
      .expect(201);

    const invalid = await request(app.getHttpServer())
      .post(`/api/v1/projects/${project.body.id}/transition`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ toStatus: 'DRAFT' });
    expect([400, 422]).toContain(invalid.status);

    const wbs = await request(app.getHttpServer())
      .post(`/api/v1/projects/${project.body.id}/wbs`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ code: '1.0', name: 'Fase 1', nodeType: 'PHASE' })
      .expect(201);

    const taskA = await request(app.getHttpServer())
      .post('/api/v1/projects/tasks')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        projectId: project.body.id,
        title: 'Tarefa A',
        wbsNodeId: wbs.body.id,
        estimateHours: 8,
      })
      .expect(201);

    const taskB = await request(app.getHttpServer())
      .post('/api/v1/projects/tasks')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ projectId: project.body.id, title: 'Tarefa B', estimateHours: 4 })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/projects/tasks/dependencies')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        predecessorId: taskA.body.id,
        successorId: taskB.body.id,
        dependencyType: 'FS',
      })
      .expect(201);

    const cycle = await request(app.getHttpServer())
      .post('/api/v1/projects/tasks/dependencies')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        predecessorId: taskB.body.id,
        successorId: taskA.body.id,
        dependencyType: 'FS',
      });
    expect([400, 409]).toContain(cycle.status);

    const ts = await request(app.getHttpServer())
      .post('/api/v1/projects/timesheets')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        projectId: project.body.id,
        taskId: taskA.body.id,
        workDate: '2026-02-01',
        hours: 2,
        description: 'Apontamento IT',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/projects/timesheets/${ts.body.id}/submit`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({})
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/projects/timesheets/${ts.body.id}/approve`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({})
      .expect(201);

    const budget = await request(app.getHttpServer())
      .post(`/api/v1/projects/${project.body.id}/budgets`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        name: 'Orçamento v1',
        lines: [{ category: 'Mão de obra', plannedAmount: 5000 }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/projects/budgets/${budget.body.id}/revise`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ reason: 'Revisão escopo', newTotal: 6000 })
      .expect(201);

    const dash = await request(app.getHttpServer())
      .get('/api/v1/projects/dashboard')
      .set('Cookie', cookies)
      .expect(200);
    expect(dash.body).toBeTruthy();
  });

  it('runs contract lifecycle with partner, obligation, amendment and project link', async () => {
    const { cookies, csrf: token } = await login('admin@core.local');

    const partners = await request(app.getHttpServer())
      .get('/api/v1/partners?pageSize=5')
      .set('Cookie', cookies)
      .expect(200);
    const partnerId = partners.body.data?.[0]?.id;
    expect(partnerId).toBeTruthy();

    const project = await request(app.getHttpServer())
      .post('/api/v1/projects')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ name: 'Projeto Contratual', plannedStartDate: '2026-01-01', plannedEndDate: '2026-12-31' })
      .expect(201);

    const contract = await request(app.getHttpServer())
      .post('/api/v1/contracts')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        title: 'Contrato Serviço IT',
        contractType: 'SERVICE',
        totalValue: 25000,
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        noticeDays: 30,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/contracts/${contract.body.id}/parties`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ partnerId, role: 'CUSTOMER', isPrimary: true })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/contracts/${contract.body.id}/projects`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ projectId: project.body.id, linkType: 'ORIGIN' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/contracts/${contract.body.id}/obligations`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        description: 'Entregar relatório mensal',
        dueDate: '2026-02-28',
        responsiblePartyRole: 'INTERNAL',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/contracts/${contract.body.id}/payment-schedules`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        sequence: 1,
        description: 'Parcela 1',
        dueDate: '2026-03-01',
        amount: 12500,
        direction: 'RECEIVABLE',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/contracts/${contract.body.id}/transition`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ toStatus: 'IN_REVIEW' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/contracts/${contract.body.id}/transition`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ toStatus: 'APPROVED' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/contracts/${contract.body.id}/transition`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ toStatus: 'ACTIVE' })
      .expect(201);

    const amendment = await request(app.getHttpServer())
      .post(`/api/v1/contracts/${contract.body.id}/amendments`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        title: 'Aditivo valor',
        amendmentType: 'VALUE',
        justification: 'Escopo adicional',
        valueDelta: 1000,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/contracts/amendments/${amendment.body.id}/submit`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({})
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/contracts/amendments/${amendment.body.id}/approve`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({})
      .expect(201);

    const renewed = await request(app.getHttpServer())
      .post(`/api/v1/contracts/${contract.body.id}/renew`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ newEndDate: '2027-12-31', notes: 'Renovação anual' })
      .expect(201);
    expect(renewed.body.contract?.status || renewed.body.status).toBeTruthy();
    expect(renewed.body.renewal?.id || renewed.body.contract?.id).toBeTruthy();

    const dash = await request(app.getHttpServer())
      .get('/api/v1/contracts/dashboard')
      .set('Cookie', cookies)
      .expect(200);
    expect(dash.body).toBeTruthy();

    // Isolation: Beta admin must not see ACME contract
    const beta = await login('admin@beta.local');
    const foreign = await request(app.getHttpServer())
      .get(`/api/v1/contracts/${contract.body.id}`)
      .set('Cookie', beta.cookies);
    expect([403, 404]).toContain(foreign.status);
  });
});
