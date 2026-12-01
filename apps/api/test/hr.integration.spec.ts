import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

const hasDb = !!process.env.DATABASE_URL;

(hasDb ? describe : describe.skip)('HR domain integration', () => {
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
    return { cookies, csrf: csrf(cookies), body: res.body };
  }

  it('returns 401 without auth on HR dashboard', async () => {
    await request(app.getHttpServer()).get('/api/v1/hr/dashboard').expect(401);
  });

  it('runs employee admit → leave conflict → recruitment convert → allocation flow', async () => {
    const { cookies, csrf: token, body } = await login('admin@core.local');
    expect(body.context.companyId).toBeTruthy();

    const dept = await request(app.getHttpServer())
      .post('/api/v1/hr/departments')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ code: `D-${Date.now()}`, name: 'Operações RH' })
      .expect(201);

    const cycle = await request(app.getHttpServer())
      .patch(`/api/v1/hr/departments/${dept.body.id}`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ parentId: dept.body.id });
    expect([400, 409]).toContain(cycle.status);

    const role = await request(app.getHttpServer())
      .post('/api/v1/hr/job-roles')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ code: `JR-${Date.now()}`, name: 'Analista', departmentId: dept.body.id, level: 2 })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/hr/work-schedules')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        code: `WS-${Date.now()}`,
        name: 'Comercial 40h',
        weeklyHours: 40,
        workDays: [1, 2, 3, 4, 5],
        startTime: '09:00',
        endTime: '18:00',
      })
      .expect(201);

    const emp = await request(app.getHttpServer())
      .post('/api/v1/hr/employees')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        fullName: 'Colaborador Integração',
        email: `colab.${Date.now()}@example.com`,
        departmentId: dept.body.id,
        jobRoleId: role.body.id,
        employmentType: 'CLT',
      })
      .expect(201);
    expect(emp.body.baseSalary == null).toBe(true);

    await request(app.getHttpServer())
      .post(`/api/v1/hr/employees/${emp.body.id}/admit`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ hiredAt: '2026-01-15' })
      .expect(201);

    const leave = await request(app.getHttpServer())
      .post('/api/v1/hr/leave-requests')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        employeeId: emp.body.id,
        leaveType: 'VACATION',
        startDate: '2026-07-01',
        endDate: '2026-07-15',
        reason: 'Férias',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/hr/leave-requests/${leave.body.id}/submit`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({})
      .expect(201);

    const overlap = await request(app.getHttpServer())
      .post('/api/v1/hr/leave-requests')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        employeeId: emp.body.id,
        leaveType: 'PERSONAL',
        startDate: '2026-07-10',
        endDate: '2026-07-12',
      });
    expect([400, 409]).toContain(overlap.status);

    const reqn = await request(app.getHttpServer())
      .post('/api/v1/hr/requisitions')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ title: 'Vaga Analista', jobRoleId: role.body.id, headcount: 1 })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/hr/requisitions/${reqn.body.id}/transition`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ toStatus: 'PENDING_APPROVAL' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/hr/requisitions/${reqn.body.id}/transition`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ toStatus: 'APPROVED' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/hr/requisitions/${reqn.body.id}/transition`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ toStatus: 'OPEN' })
      .expect(201);

    const openings = await request(app.getHttpServer())
      .get(`/api/v1/hr/openings?requisitionId=${reqn.body.id}`)
      .set('Cookie', cookies);
    const openingId = openings.body?.data?.[0]?.id || openings.body?.[0]?.id;

    const cand = await request(app.getHttpServer())
      .post('/api/v1/hr/candidates')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        fullName: 'Candidato Convertível',
        email: `cand.${Date.now()}@example.com`,
        openingId,
      })
      .expect(201);

    for (const toStatus of ['SCREENING', 'INTERVIEW', 'OFFER'] as const) {
      await request(app.getHttpServer())
        .post(`/api/v1/hr/candidates/${cand.body.id}/transition`)
        .set('Cookie', cookies)
        .set('x-csrf-token', token)
        .send({ toStatus })
        .expect(201);
    }

    const converted = await request(app.getHttpServer())
      .post(`/api/v1/hr/candidates/${cand.body.id}/convert-to-employee`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ activate: true })
      .expect(201);
    const newEmpId = converted.body.employeeId || converted.body.employee?.id || converted.body.id;
    expect(newEmpId).toBeTruthy();

    const dup = await request(app.getHttpServer())
      .post(`/api/v1/hr/candidates/${cand.body.id}/convert-to-employee`)
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ activate: true });
    expect([400, 409]).toContain(dup.status);

    const project = await request(app.getHttpServer())
      .post('/api/v1/projects')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({ name: 'Projeto RH Alocação', plannedStartDate: '2026-01-01', plannedEndDate: '2026-12-31' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/hr/allocations')
      .set('Cookie', cookies)
      .set('x-csrf-token', token)
      .send({
        employeeId: emp.body.id,
        projectId: project.body.id,
        roleName: 'Especialista',
        allocationPct: 50,
        startDate: '2026-03-01',
        endDate: '2026-06-30',
      })
      .expect(201);

    const dash = await request(app.getHttpServer())
      .get('/api/v1/hr/dashboard')
      .set('Cookie', cookies)
      .expect(200);
    expect(dash.body).toBeTruthy();

    const listRes = await request(app.getHttpServer())
      .get('/api/v1/hr/employees?pageSize=5')
      .set('Cookie', cookies)
      .expect(200);
    expect(listRes.body.data[0]?.documentCpf).toBeUndefined();
    expect(listRes.body.data[0]?.baseSalary).toBeUndefined();

    const viewer = await login('viewer@core.local');
    await request(app.getHttpServer())
      .get('/api/v1/hr/employees')
      .set('Cookie', viewer.cookies)
      .expect(403);

    const beta = await login('admin@beta.local');
    const foreign = await request(app.getHttpServer())
      .get(`/api/v1/hr/employees/${emp.body.id}`)
      .set('Cookie', beta.cookies);
    expect([403, 404]).toContain(foreign.status);
  });
});
