import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import * as crypto from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

const hasDb = !!process.env.DATABASE_URL;

(hasDb ? describe : describe.skip)('Workflow BPM domain integration', () => {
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

  it('enforces auth (401) and RBAC (403 for viewer)', async () => {
    await request(app.getHttpServer()).get('/api/v1/workflows/dashboard').expect(401);
    const viewer = await login('viewer@core.local');
    await request(app.getHttpServer())
      .get('/api/v1/workflows/definitions')
      .set('Cookie', viewer.cookies)
      .expect(403);
  });

  it('creates draft, validates, publishes immutable version, clones v2, and enforces multi-tenant isolation', async () => {
    const admin = await login('admin@core.local');
    const beta = await login('admin@beta.local');
    const code = `WF-PAR-${Date.now()}`;

    // Create definition with parallel gateway split + join + timer
    const created = await request(app.getHttpServer())
      .post('/api/v1/workflows/definitions')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        code,
        name: 'Fluxo Paralelo e Timer',
        category: 'OPERACOES',
        businessModule: 'PROJECTS',
        preventSelfApproval: false,
        nodes: [
          { nodeKey: 'start', nodeType: 'START', label: 'Início', posX: 40, posY: 160 },
          { nodeKey: 'split', nodeType: 'PARALLEL_GATEWAY', label: 'Abrir Paralelo', posX: 200, posY: 160 },
          {
            nodeKey: 'task_a',
            nodeType: 'USER_TASK',
            label: 'Revisão Técnica',
            posX: 380,
            posY: 80,
            configJson: { assigneeRoleCode: 'org_admin', slaMinutes: 60 },
          },
          {
            nodeKey: 'task_b',
            nodeType: 'USER_TASK',
            label: 'Revisão Financeira',
            posX: 380,
            posY: 240,
            configJson: { assigneeRoleCode: 'org_admin', slaMinutes: 60 },
          },
          { nodeKey: 'join', nodeType: 'PARALLEL_GATEWAY', label: 'Sincronizar', posX: 560, posY: 160 },
          { nodeKey: 'timer_1', nodeType: 'TIMER', label: 'Espera 1s', posX: 740, posY: 160, configJson: { delaySeconds: 1 } },
          { nodeKey: 'notif_1', nodeType: 'NOTIFICATION', label: 'Aviso Final', posX: 900, posY: 160, configJson: { recipientType: 'INITIATOR', title: 'Concluído' } },
          { nodeKey: 'end', nodeType: 'END', label: 'Fim', posX: 1060, posY: 160 },
        ],
        transitions: [
          { edgeKey: 'e1', fromNodeKey: 'start', toNodeKey: 'split' },
          { edgeKey: 'e2', fromNodeKey: 'split', toNodeKey: 'task_a' },
          { edgeKey: 'e3', fromNodeKey: 'split', toNodeKey: 'task_b' },
          { edgeKey: 'e4', fromNodeKey: 'task_a', toNodeKey: 'join' },
          { edgeKey: 'e5', fromNodeKey: 'task_b', toNodeKey: 'join' },
          { edgeKey: 'e6', fromNodeKey: 'join', toNodeKey: 'timer_1' },
          { edgeKey: 'e7', fromNodeKey: 'timer_1', toNodeKey: 'notif_1' },
          { edgeKey: 'e8', fromNodeKey: 'notif_1', toNodeKey: 'end' },
        ],
      })
      .expect(201);

    const defId = created.body.id;
    const v1Id = created.body.versions[0].id;

    // Beta org cannot read ACME definition
    await request(app.getHttpServer())
      .get(`/api/v1/workflows/definitions/${defId}`)
      .set('Cookie', beta.cookies)
      .expect(404);

    // Validate & publish v1
    const val = await request(app.getHttpServer())
      .post(`/api/v1/workflows/definitions/${defId}/versions/${v1Id}/validate`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .expect(201);
    expect(val.body.valid).toBe(true);

    await request(app.getHttpServer())
      .post(`/api/v1/workflows/definitions/${defId}/versions/${v1Id}/publish`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .expect(201);

    // Published version must be immutable
    await request(app.getHttpServer())
      .put(`/api/v1/workflows/definitions/${defId}/versions/${v1Id}`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        nodes: [{ nodeKey: 'start', nodeType: 'START', label: 'Hacked' }],
        transitions: [],
      })
      .expect(409);

    // Clone to v2 DRAFT
    const v2 = await request(app.getHttpServer())
      .post(`/api/v1/workflows/definitions/${defId}/versions`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({})
      .expect(201);
    expect(v2.body.version).toBe(2);
    expect(v2.body.status).toBe('DRAFT');

    // Start instance (idempotency check too)
    const idemKey = `wf-start-par:${Date.now()}`;
    const inst = await request(app.getHttpServer())
      .post('/api/v1/workflows/instances')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({ definitionId: defId, idempotencyKey: idemKey, context: { amount: 500 } })
      .expect(201);
    const instDup = await request(app.getHttpServer())
      .post('/api/v1/workflows/instances')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({ definitionId: defId, idempotencyKey: idemKey })
      .expect(201);
    expect(instDup.body.id).toBe(inst.body.id);

    expect(inst.body.status).toBe('WAITING');
    expect(inst.body.tasks).toHaveLength(2);

    const taskA = inst.body.tasks.find((t: { nodeKey: string }) => t.nodeKey === 'task_a');
    const taskB = inst.body.tasks.find((t: { nodeKey: string }) => t.nodeKey === 'task_b');

    // Complete task A alone -> parallel join waits
    await request(app.getHttpServer())
      .post(`/api/v1/workflows/tasks/${taskA.id}/decide`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({ decision: 'COMPLETED' })
      .expect(201);

    // Concurrent double-completion on taskA must fail (409)
    await request(app.getHttpServer())
      .post(`/api/v1/workflows/tasks/${taskA.id}/decide`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({ decision: 'COMPLETED' })
      .expect(409);

    const mid = await request(app.getHttpServer())
      .get(`/api/v1/workflows/instances/${inst.body.id}`)
      .set('Cookie', admin.cookies)
      .expect(200);
    expect(mid.body.status).toBe('WAITING');
    expect(mid.body.timers).toHaveLength(0); // join still waiting for task_b

    // Complete task B -> join completes -> advances into TIMER
    await request(app.getHttpServer())
      .post(`/api/v1/workflows/tasks/${taskB.id}/decide`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({ decision: 'COMPLETED' })
      .expect(201);

    const atTimer = await request(app.getHttpServer())
      .get(`/api/v1/workflows/instances/${inst.body.id}`)
      .set('Cookie', admin.cookies)
      .expect(200);
    expect(atTimer.body.status).toBe('WAITING');
    expect(atTimer.body.timers).toHaveLength(1);
    const timerId = atTimer.body.timers[0].id;

    // Invalid internal worker signature rejected with 401
    await request(app.getHttpServer())
      .post(`/api/v1/workflows/internal/timers/${timerId}/fire`)
      .send({})
      .expect(401);

    // Wait >1s then fire timer via signed worker callback twice (idempotent!)
    await new Promise((r) => setTimeout(r, 1100));
    const ts = String(Date.now());
    const sig = crypto
      .createHmac('sha256', process.env.JWT_ACCESS_SECRET || '')
      .update(`${ts}:${timerId}`)
      .digest('hex');

    const fired1 = await request(app.getHttpServer())
      .post(`/api/v1/workflows/internal/timers/${timerId}/fire`)
      .set('x-worker-timestamp', ts)
      .set('x-worker-signature', sig)
      .send({})
      .expect(201);
    expect(fired1.body.fired).toBe(true);

    const fired2 = await request(app.getHttpServer())
      .post(`/api/v1/workflows/internal/timers/${timerId}/fire`)
      .set('x-worker-timestamp', ts)
      .set('x-worker-signature', sig)
      .send({})
      .expect(201);
    expect(fired2.body.skipped).toBe(true);

    const finished = await request(app.getHttpServer())
      .get(`/api/v1/workflows/instances/${inst.body.id}`)
      .set('Cookie', admin.cookies)
      .expect(200);
    expect(finished.body.status).toBe('COMPLETED');
  });

  it('enforces anti-self-approval and integrates real Purchasing & HR modules with Outbox', async () => {
    const admin = await login('admin@core.local');
    const orgId = admin.body.context.organizationId;
    const companyId = admin.body.context.companyId;

    // Create a second approver user with org_admin role in ACME so segregation of duties works realistically
    const approverEmail = `wf-approver-${Date.now()}@core.local`;
    const role = await prisma.role.findFirstOrThrow({
      where: { organizationId: orgId, code: 'org_admin' },
    });
    const createdUser = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        email: approverEmail,
        name: 'Aprovador Financeiro/Compras',
        password: 'CoreAdmin!2024',
        companyIds: [companyId],
        roles: [{ roleId: role.id }],
      })
      .expect(201);
    expect(createdUser.body.id).toBeTruthy();
    const approver = await login(approverEmail);

    // Create a real PurchaseOrder and submit to PENDING_APPROVAL via Purchasing API
    const supplierRes = await request(app.getHttpServer())
      .get('/api/v1/suppliers?pageSize=5')
      .set('Cookie', admin.cookies)
      .expect(200);
    const supplierId = supplierRes.body.data[0].id;
    const prodRes = await request(app.getHttpServer())
      .get('/api/v1/products?search=NB-14&pageSize=5')
      .set('Cookie', admin.cookies)
      .expect(200);
    const catalogItemId = prodRes.body.data[0].id;

    const po = await request(app.getHttpServer())
      .post('/api/v1/purchase-orders')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId,
        partnerId: supplierId,
        items: [{ catalogItemId, quantity: 2, unitPrice: 1500 }],
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/purchase-orders/${po.body.id}/submit`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .expect(201);

    // Start seeded PROC-APROV-COMPRA instance as admin@core.local
    const inst = await request(app.getHttpServer())
      .post('/api/v1/workflows/instances')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        definitionCode: 'PROC-APROV-COMPRA',
        companyId,
        businessModule: 'PURCHASING',
        businessEntityType: 'purchase_order',
        businessEntityId: po.body.id,
        context: { total: 3000 },
      })
      .expect(201);

    const taskId = inst.body.tasks[0].id;

    // Claim and delegate task test
    await request(app.getHttpServer())
      .post(`/api/v1/workflows/tasks/${taskId}/claim`)
      .set('Cookie', approver.cookies)
      .set('x-csrf-token', approver.csrf)
      .expect(201);

    // Self-approval by initiator (admin@core.local) MUST be blocked (403)
    await request(app.getHttpServer())
      .post(`/api/v1/workflows/tasks/${taskId}/decide`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({ decision: 'APPROVED', justification: 'Tentativa autoaprovação' })
      .expect(403);

    // Distinct approver approves -> EXCLUSIVE_GATEWAY -> SERVICE_TASK (purchasing.approve_order) -> COMPLETED
    await request(app.getHttpServer())
      .post(`/api/v1/workflows/tasks/${taskId}/decide`)
      .set('Cookie', approver.cookies)
      .set('x-csrf-token', approver.csrf)
      .send({ decision: 'APPROVED', justification: 'Orçamento validado' })
      .expect(201);

    const instDone = await request(app.getHttpServer())
      .get(`/api/v1/workflows/instances/${inst.body.id}`)
      .set('Cookie', admin.cookies)
      .expect(200);
    expect(instDone.body.status).toBe('COMPLETED');
    expect(instDone.body.approvals).toHaveLength(1);
    expect(instDone.body.approvals[0].justification).toBe('Orçamento validado');

    // Real Purchasing module order is now APPROVED (domain state owned by PurchasingService!)
    const poAfter = await request(app.getHttpServer())
      .get(`/api/v1/purchase-orders/${po.body.id}`)
      .set('Cookie', admin.cookies)
      .expect(200);
    expect(poAfter.body.status).toBe('APPROVED');

    // Notifications created for initiator & read inbox works
    const notifs = await request(app.getHttpServer())
      .get('/api/v1/workflows/notifications?unreadOnly=true')
      .set('Cookie', admin.cookies)
      .expect(200);
    expect(notifs.body.data.length).toBeGreaterThan(0);

    await request(app.getHttpServer())
      .post('/api/v1/workflows/notifications/read-all')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .expect(201);

    // Outbox events persisted for workflow approval / completion
    const outboxCount = await prisma.outboxEvent.count({
      where: { organizationId: orgId, aggregateId: inst.body.id },
    });
    expect(outboxCount).toBeGreaterThanOrEqual(2);

    // Dashboard returns real counts
    const dash = await request(app.getHttpServer())
      .get('/api/v1/workflows/dashboard')
      .set('Cookie', admin.cookies)
      .expect(200);
    expect(dash.body.kpis.completed).toBeGreaterThanOrEqual(1);
  });

  it('supports SLA escalation and suspend/resume/cancel lifecycle', async () => {
    const admin = await login('admin@core.local');
    const inst = await request(app.getHttpServer())
      .post('/api/v1/workflows/instances')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        definitionCode: 'PROC-REVISAO-CONTRATO',
        context: { contractCode: 'CTR-TEST' },
      })
      .expect(201);
    const taskId = inst.body.tasks[0].id;

    // Backdate escalationAt so SLA escalation fires
    await prisma.workflowTask.update({
      where: { id: taskId },
      data: { escalationAt: new Date(Date.now() - 60_000), dueAt: new Date(Date.now() - 60_000) },
    });

    const esc = await request(app.getHttpServer())
      .post('/api/v1/workflows/escalations/process-due')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .expect(201);
    expect(esc.body.escalatedCount).toBeGreaterThanOrEqual(1);

    await request(app.getHttpServer())
      .post(`/api/v1/workflows/instances/${inst.body.id}/suspend`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({ reason: 'Aguardando parecer' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/workflows/instances/${inst.body.id}/resume`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({ reason: 'Parecer entregue' })
      .expect(201);

    const cancelled = await request(app.getHttpServer())
      .post(`/api/v1/workflows/instances/${inst.body.id}/cancel`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({ reason: 'Solicitação encerrada' })
      .expect(201);
    expect(cancelled.body.status).toBe('CANCELLED');
  });

  it('orchestrates real HR leave, Contract approval, Project change request, delegation, and rejection branch', async () => {
    const admin = await login('admin@core.local');
    const orgId = admin.body.context.organizationId;
    const companyId = admin.body.context.companyId;
    const role = await prisma.role.findFirstOrThrow({
      where: { organizationId: orgId, code: 'org_admin' },
    });
    const approverEmail = `wf-approver2-${Date.now()}@core.local`;
    const createdUser = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        email: approverEmail,
        name: 'Gestor Delegado',
        password: 'CoreAdmin!2024',
        companyIds: [companyId],
        roles: [{ roleId: role.id }],
      })
      .expect(201);
    const approver = await login(approverEmail);

    // 1) HR Leave Approval via PROC-APROV-AUSENCIA
    const emp = await request(app.getHttpServer())
      .post('/api/v1/hr/employees')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        fullName: `Colab WF ${Date.now()}`,
        email: `colab.wf.${Date.now()}@example.com`,
        employmentType: 'CLT',
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/hr/employees/${emp.body.id}/admit`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({ hiredAt: '2026-01-10' })
      .expect(201);
    const leave = await request(app.getHttpServer())
      .post('/api/v1/hr/leave-requests')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        employeeId: emp.body.id,
        leaveType: 'VACATION',
        startDate: '2027-02-01',
        endDate: '2027-02-05',
        reason: 'Férias programadas',
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/hr/leave-requests/${leave.body.id}/submit`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({})
      .expect(201);

    const hrInst = await request(app.getHttpServer())
      .post('/api/v1/workflows/instances')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        definitionCode: 'PROC-APROV-AUSENCIA',
        businessModule: 'HR',
        businessEntityType: 'hr_leave_request',
        businessEntityId: leave.body.id,
      })
      .expect(201);

    // Delegate task to approver user, then approve
    const hrTaskId = hrInst.body.tasks[0].id;
    await request(app.getHttpServer())
      .post(`/api/v1/workflows/tasks/${hrTaskId}/delegate`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({ targetUserId: createdUser.body.id, reason: 'Substituição de férias' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/workflows/tasks/${hrTaskId}/decide`)
      .set('Cookie', approver.cookies)
      .set('x-csrf-token', approver.csrf)
      .send({ decision: 'APPROVED', justification: 'Escala compatível' })
      .expect(201);

    const leaveAfter = await prisma.hrLeaveRequest.findUniqueOrThrow({ where: { id: leave.body.id } });
    expect(leaveAfter.status).toBe('APPROVED');

    // 2) Contracts approval via PROC-REVISAO-CONTRATO (plus rejection gateway path on second contract)
    const ctr = await request(app.getHttpServer())
      .post('/api/v1/contracts')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        title: `Contrato BPM ${Date.now()}`,
        contractType: 'SERVICE',
        totalValue: 25000,
        startDate: '2026-06-01',
        endDate: '2027-06-01',
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/contracts/${ctr.body.id}/transition`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({ toStatus: 'IN_REVIEW' })
      .expect(201);

    const ctrInst = await request(app.getHttpServer())
      .post('/api/v1/workflows/instances')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        definitionCode: 'PROC-REVISAO-CONTRATO',
        businessModule: 'CONTRACTS',
        businessEntityType: 'contract',
        businessEntityId: ctr.body.id,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/workflows/tasks/${ctrInst.body.tasks[0].id}/decide`)
      .set('Cookie', approver.cookies)
      .set('x-csrf-token', approver.csrf)
      .send({ decision: 'APPROVED', justification: 'Cláusulas jurídicas OK' })
      .expect(201);

    const ctrAfter = await prisma.contract.findUniqueOrThrow({ where: { id: ctr.body.id } });
    expect(ctrAfter.status).toBe('APPROVED');

    // Rejection branch check on PO (leaves PO unapproved when rejected)
    const supplierRes = await request(app.getHttpServer())
      .get('/api/v1/suppliers?pageSize=5')
      .set('Cookie', admin.cookies)
      .expect(200);
    const prodRes = await request(app.getHttpServer())
      .get('/api/v1/products?search=NB-14&pageSize=5')
      .set('Cookie', admin.cookies)
      .expect(200);
    const po2 = await request(app.getHttpServer())
      .post('/api/v1/purchase-orders')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        companyId,
        partnerId: supplierRes.body.data[0].id,
        items: [{ catalogItemId: prodRes.body.data[0].id, quantity: 1, unitPrice: 900 }],
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/purchase-orders/${po2.body.id}/submit`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .expect(201);

    const rejInst = await request(app.getHttpServer())
      .post('/api/v1/workflows/instances')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        definitionCode: 'PROC-APROV-COMPRA',
        businessModule: 'PURCHASING',
        businessEntityType: 'purchase_order',
        businessEntityId: po2.body.id,
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/workflows/tasks/${rejInst.body.tasks[0].id}/decide`)
      .set('Cookie', approver.cookies)
      .set('x-csrf-token', approver.csrf)
      .send({ decision: 'REJECTED', justification: 'Sem verba no centro de custo' })
      .expect(201);
    const rejDone = await request(app.getHttpServer())
      .get(`/api/v1/workflows/instances/${rejInst.body.id}`)
      .set('Cookie', admin.cookies)
      .expect(200);
    expect(rejDone.body.status).toBe('COMPLETED');
    const po2After = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po2.body.id } });
    expect(po2After.status).toBe('PENDING_APPROVAL');

    // 3) Projects change request integration via published workflow
    const proj = await request(app.getHttpServer())
      .post('/api/v1/projects')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({ name: `Projeto BPM ${Date.now()}`, plannedStartDate: '2026-01-01', plannedEndDate: '2026-12-31' })
      .expect(201);
    const cr = await request(app.getHttpServer())
      .post(`/api/v1/projects/${proj.body.id}/change-requests`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({ title: 'Mudança de escopo BPM', justification: 'Incluir integração ERP', impactScope: 'Prazo +5d' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/projects/change-requests/${cr.body.id}/transition`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({ toStatus: 'SUBMITTED' })
      .expect(201);

    const projWf = await request(app.getHttpServer())
      .post('/api/v1/workflows/definitions')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        code: `WF-PROJ-${Date.now()}`,
        name: 'Aprovação Mudança Projeto',
        businessModule: 'PROJECTS',
        nodes: [
          { nodeKey: 'start', nodeType: 'START', label: 'Início' },
          { nodeKey: 'aprov', nodeType: 'APPROVAL', label: 'Aprovar Mudança', configJson: { assigneeRoleCode: 'org_admin' } },
          { nodeKey: 'svc', nodeType: 'SERVICE_TASK', label: 'Aplicar Mudança', configJson: { actionKey: 'projects.approve_change_request' } },
          { nodeKey: 'end', nodeType: 'END', label: 'Fim' },
        ],
        transitions: [
          { edgeKey: 'e1', fromNodeKey: 'start', toNodeKey: 'aprov' },
          { edgeKey: 'e2', fromNodeKey: 'aprov', toNodeKey: 'svc' },
          { edgeKey: 'e3', fromNodeKey: 'svc', toNodeKey: 'end' },
        ],
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/workflows/definitions/${projWf.body.id}/versions/${projWf.body.versions[0].id}/publish`)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .expect(201);

    const projInst = await request(app.getHttpServer())
      .post('/api/v1/workflows/instances')
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrf)
      .send({
        definitionId: projWf.body.id,
        businessModule: 'PROJECTS',
        businessEntityType: 'project_change_request',
        businessEntityId: cr.body.id,
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/workflows/tasks/${projInst.body.tasks[0].id}/decide`)
      .set('Cookie', approver.cookies)
      .set('x-csrf-token', approver.csrf)
      .send({ decision: 'APPROVED', justification: 'Aprovado pelo comitê' })
      .expect(201);
    const crAfter = await prisma.projectChangeRequest.findUniqueOrThrow({ where: { id: cr.body.id } });
    expect(crAfter.status).toBe('APPROVED');
  });
});
