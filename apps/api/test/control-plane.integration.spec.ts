import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { EntitlementService } from '../src/modules/control-plane/entitlement.service';

const hasDb = !!process.env.DATABASE_URL;

(hasDb ? describe : describe.skip)('Control Plane, Licensing & Provisioning integration', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let entitlements: EntitlementService;
  const password = process.env.SEED_ADMIN_PASSWORD || 'CoreAdmin!2024';

  let orgAId: string;
  let orgBId: string;
  let sandboxOrgId: string | null = null;
  let sandboxRoleId: string | null = null;
  let sandboxUserId: string | null = null;
  let sandboxPlanCode: string | null = null;
  let createdInstallationId: string | null = null;

  function cookiesOf(res: request.Response) {
    const raw = res.headers['set-cookie'];
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    return list.map((c) => c.split(';')[0]).join('; ');
  }

  function csrf(cookie: string) {
    return /core_csrf=([^;]+)/.exec(cookie)?.[1] || '';
  }

  async function loginAs(email: string, switchOrgId?: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(201);
    let cookie = cookiesOf(res);
    let token = csrf(cookie);
    let body = res.body;

    if (switchOrgId && body.context.organizationId !== switchOrgId) {
      const sw = await request(app.getHttpServer())
        .post('/api/v1/auth/switch-context')
        .set('Cookie', cookie)
        .set('x-csrf-token', token)
        .send({ organizationId: switchOrgId })
        .expect(201);
      const swCookies = cookiesOf(sw);
      if (swCookies) {
        cookie = swCookies;
        token = csrf(swCookies);
      }
      body = sw.body;
    }
    return { cookie, csrf: token, body };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    prisma = app.get(PrismaService);
    entitlements = app.get(EntitlementService);

    const orgA = await prisma.organization.findFirstOrThrow({ where: { slug: 'acme-demo' } });
    const orgB = await prisma.organization.findFirstOrThrow({ where: { slug: 'beta-isolada' } });
    orgAId = orgA.id;
    orgBId = orgB.id;
  }, 60_000);

  afterAll(async () => {
    if (createdInstallationId) {
      await prisma.platformLicenseValidationLog.deleteMany({
        where: { installationId: createdInstallationId },
      });
      await prisma.platformLicenseToken.deleteMany({
        where: { installationId: createdInstallationId },
      });
      await prisma.platformInstallation.deleteMany({ where: { id: createdInstallationId } });
    }
    if (sandboxOrgId) {
      await prisma.platformLicenseValidationLog.deleteMany({
        where: { organizationId: sandboxOrgId },
      });
      await prisma.platformLicenseToken.deleteMany({ where: { organizationId: sandboxOrgId } });
      await prisma.tenantSubscriptionHistory.deleteMany({
        where: { organizationId: sandboxOrgId },
      });
      await prisma.tenantSubscription.deleteMany({ where: { organizationId: sandboxOrgId } });
      await prisma.auditLog.deleteMany({ where: { organizationId: sandboxOrgId } });
      await prisma.outboxEvent.deleteMany({ where: { organizationId: sandboxOrgId } });
      await prisma.userRole.deleteMany({ where: { organizationId: sandboxOrgId } });
      await prisma.role.deleteMany({ where: { organizationId: sandboxOrgId } });
      await prisma.organizationMembership.deleteMany({ where: { organizationId: sandboxOrgId } });
      if (sandboxUserId) {
        await prisma.session.deleteMany({ where: { userId: sandboxUserId } });
        await prisma.accessLog.deleteMany({ where: { userId: sandboxUserId } });
        await prisma.user.deleteMany({ where: { id: sandboxUserId } });
      }
      await prisma.organization.deleteMany({ where: { id: sandboxOrgId } });
    }
    if (sandboxPlanCode) {
      await prisma.platformPlan.deleteMany({ where: { code: sandboxPlanCode } });
    }
    if (sandboxRoleId) {
      await prisma.role.deleteMany({ where: { id: sandboxRoleId } });
    }
    entitlements.invalidateAll();
    await app.close();
  });

  test('Catalog lists real modules, rejects dependency cycles (DAG) and prevents disabling CORE_ADMIN', async () => {
    const plat = await loginAs('platform@core.local');
    const modRes = await request(app.getHttpServer())
      .get('/api/v1/control-plane/modules')
      .set('Cookie', plat.cookie)
      .expect(200);

    const codes = modRes.body.map((m: { code: string }) => m.code);
    expect(codes).toEqual(
      expect.arrayContaining(['CORE_ADMIN', 'COMMERCIAL', 'FINANCE', 'FISCAL', 'ANALYTICS']),
    );
    expect(codes.length).toBeGreaterThanOrEqual(16);

    // Self-dependency cycle rejected
    await request(app.getHttpServer())
      .patch('/api/v1/control-plane/modules/CRM')
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({ dependencyCodes: ['CRM'] })
      .expect(400);

    // Indirect cycle rejected: COMMERCIAL depends on CORE_ADMIN; making CORE_ADMIN depend on COMMERCIAL creates CORE_ADMIN -> COMMERCIAL -> CORE_ADMIN
    await request(app.getHttpServer())
      .patch('/api/v1/control-plane/modules/CORE_ADMIN')
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({ dependencyCodes: ['COMMERCIAL'] })
      .expect(400);

    // Core module cannot be disabled
    await request(app.getHttpServer())
      .patch('/api/v1/control-plane/modules/CORE_ADMIN')
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({ status: 'DISABLED' })
      .expect(400);

    // Plan integrity: cannot include FISCAL without its dependencies (COMMERCIAL, ACCOUNTING)
    await request(app.getHttpServer())
      .post('/api/v1/control-plane/plans')
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({
        code: 'INVALID_BROKEN_PLAN',
        name: 'Broken Plan',
        description: 'Missing dependencies',
        deploymentMode: 'SAAS',
        moduleCodes: ['CORE_ADMIN', 'FISCAL'],
      })
      .expect(400);

    // Valid custom plan succeeds
    sandboxPlanCode = `CP_TEST_PLAN_${Date.now()}`;
    await request(app.getHttpServer())
      .post('/api/v1/control-plane/plans')
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({
        code: sandboxPlanCode,
        name: 'Plano Teste Control Plane',
        description: 'Plano válido para testes automatizados',
        deploymentMode: 'SAAS',
        limits: { maxUsers: 1, maxCompanies: 2, maxBranches: 4 },
        moduleCodes: ['CORE_ADMIN', 'COMMERCIAL', 'FINANCE'],
      })
      .expect(201);
  });

  test('Security separation: ORG_ADMIN cannot manage global Control Plane, secrets never leak, and tenant isolation holds', async () => {
    const plat = await loginAs('platform@core.local');
    const orgAdminA = await loginAs('admin@core.local');
    const orgAdminB = await loginAs('admin@beta.local');
    const viewerA = await loginAs('viewer@core.local');

    expect(plat.body.user.isPlatformAdmin).toBe(true);
    expect(orgAdminA.body.user.isPlatformAdmin).toBe(false);
    expect(orgAdminB.body.user.isPlatformAdmin).toBe(false);

    // ORG_ADMIN can read own tenant summary, NEVER global Control Plane
    const tenantSum = await request(app.getHttpServer())
      .get('/api/v1/control-plane/tenant/summary')
      .set('Cookie', orgAdminA.cookie)
      .expect(200);
    expect(tenantSum.body.organizationId).toBe(orgAId);

    await request(app.getHttpServer())
      .get('/api/v1/control-plane/overview')
      .set('Cookie', orgAdminA.cookie)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/control-plane/plans')
      .set('Cookie', orgAdminA.cookie)
      .set('x-csrf-token', orgAdminA.csrf)
      .send({
        code: 'HIJACK_PLAN',
        name: 'Hijack',
        description: 'Should fail',
        deploymentMode: 'SAAS',
        moduleCodes: ['CORE_ADMIN'],
      })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/control-plane/licenses/issue')
      .set('Cookie', orgAdminB.cookie)
      .set('x-csrf-token', orgAdminB.csrf)
      .send({ organizationId: orgAId })
      .expect(403);

    // Viewer lacks even control_plane.tenant.read
    await request(app.getHttpServer())
      .get('/api/v1/control-plane/tenant/summary')
      .set('Cookie', viewerA.cookie)
      .expect(403);

    // ORG_ADMIN cannot create an organization role granting platform_only permissions
    await request(app.getHttpServer())
      .post('/api/v1/roles')
      .set('Cookie', orgAdminA.cookie)
      .set('x-csrf-token', orgAdminA.csrf)
      .send({
        code: 'attempted_platform_escalation',
        name: 'Escalation Test',
        permissions: ['control_plane.licenses.manage'],
      })
      .expect(403);

    // Overview never leaks signing secrets or password hashes
    const overviewRes = await request(app.getHttpServer())
      .get('/api/v1/control-plane/overview')
      .set('Cookie', plat.cookie)
      .expect(200);
    const serialized = JSON.stringify(overviewRes.body);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('licenseSecret');
    expect(serialized).not.toContain(process.env.JWT_ACCESS_SECRET || 'unlikely_match_xyz');
  });

  test('Entitlements & RBAC are cumulative, limits are enforced, cache invalidates on subscription changes, and Enterprise offline licenses work', async () => {
    const plat = await loginAs('platform@core.local');

    // Create isolated sandbox org + ORG_ADMIN user with full TENANT_ALL_PERMISSIONS
    const sandboxEmail = `cp-sandbox-${Date.now()}@core.local`;
    const adminSource = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@core.local' } });
    const sandboxOrg = await prisma.organization.create({
      data: {
        name: 'Sandbox Control Plane Org',
        slug: `cp-sandbox-${Date.now()}`,
        status: 'ACTIVE',
      },
    });
    sandboxOrgId = sandboxOrg.id;

    const allPerms = await prisma.permission.findMany();
    const role = await prisma.role.create({
      data: {
        organizationId: sandboxOrg.id,
        code: 'sandbox_org_admin',
        name: 'Sandbox Admin',
        isSystem: false,
        rolePermissions: {
          create: allPerms
            .filter((p) => !p.code.startsWith('control_plane.') || p.code === 'control_plane.tenant.read')
            .map((p) => ({ permissionId: p.id })),
        },
      },
    });
    sandboxRoleId = role.id;

    const sandboxUser = await prisma.user.create({
      data: {
        email: sandboxEmail,
        name: 'Sandbox Admin User',
        passwordHash: adminSource.passwordHash,
        status: 'ACTIVE',
        isPlatformAdmin: false,
      },
    });
    sandboxUserId = sandboxUser.id;

    await prisma.organizationMembership.create({
      data: { organizationId: sandboxOrg.id, userId: sandboxUser.id, isDefault: true, status: 'ACTIVE' },
    });
    await prisma.userRole.create({
      data: { organizationId: sandboxOrg.id, userId: sandboxUser.id, roleId: role.id },
    });

    // Assign CORE_STARTER (has COMMERCIAL, FINANCE; does NOT have FISCAL or PRODUCTION) with maxUsers = 1
    const createSubRes = await request(app.getHttpServer())
      .post('/api/v1/control-plane/subscriptions')
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({
        organizationId: sandboxOrg.id,
        planCode: 'CORE_STARTER',
        status: 'ACTIVE',
        limitsOverride: { maxUsers: 1 },
      })
      .expect(201);
    const subId = createSubRes.body.id as string;

    const sandboxSession = await loginAs(sandboxEmail);

    // User has RBAC for both quotations (COMMERCIAL) and fiscal (FISCAL).
    // COMMERCIAL is entitled -> 200; FISCAL is NOT entitled -> 403!
    await request(app.getHttpServer())
      .get('/api/v1/quotations')
      .set('Cookie', sandboxSession.cookie)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/fiscal/reference-tables')
      .set('Cookie', sandboxSession.cookie)
      .expect(403);

    // Limit enforcement: maxUsers = 1 and 1 active user already exists -> creating 2nd user fails with 403
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', sandboxSession.cookie)
      .set('x-csrf-token', sandboxSession.csrf)
      .send({
        email: `extra-${Date.now()}@core.local`,
        name: 'Extra Limit User',
        password: 'CoreAdmin!2024',
      })
      .expect(403);

    // Upgrade to CORE_ENTERPRISE -> cache invalidates -> FISCAL immediately returns 200!
    await request(app.getHttpServer())
      .patch(`/api/v1/control-plane/subscriptions/${subId}`)
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({ planCode: 'CORE_ENTERPRISE', reason: 'Upgrade test' })
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/fiscal/reference-tables')
      .set('Cookie', sandboxSession.cookie)
      .expect(200);

    // Suspend subscription -> COMMERCIAL immediately denied with 403
    await request(app.getHttpServer())
      .patch(`/api/v1/control-plane/subscriptions/${subId}`)
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({ status: 'SUSPENDED', reason: 'Suspension check' })
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/quotations')
      .set('Cookie', sandboxSession.cookie)
      .expect(403);

    // Reactivate for Enterprise license & provisioning tests
    await request(app.getHttpServer())
      .patch(`/api/v1/control-plane/subscriptions/${subId}`)
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({ status: 'ACTIVE', reason: 'Reactivated' })
      .expect(200);

    // Provisioning lifecycle + idempotency + Enterprise Dedicated license
    const installKey = `ent-sandbox-${Date.now()}`;
    const regPayload = {
      installationKey: installKey,
      name: 'Sandbox Enterprise Dedicated',
      deploymentMode: 'ENTERPRISE_DEDICATED',
      organizationId: sandboxOrg.id,
      gracePeriodHours: 48,
      enabledModules: ['CORE_ADMIN', 'COMMERCIAL', 'FINANCE'],
      idempotencyKey: `idem-${installKey}`,
    };
    const inst1 = await request(app.getHttpServer())
      .post('/api/v1/control-plane/installations')
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send(regPayload)
      .expect(201);
    createdInstallationId = inst1.body.id;

    // Duplicate registration with same idempotencyKey returns same installation idempotently
    const inst2 = await request(app.getHttpServer())
      .post('/api/v1/control-plane/installations')
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send(regPayload)
      .expect(201);
    expect(inst2.body.id).toBe(createdInstallationId);

    // Invalid direct jump PENDING -> PROVISIONED rejected (400)
    await request(app.getHttpServer())
      .post(`/api/v1/control-plane/installations/${createdInstallationId}/transition`)
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({ targetStatus: 'PROVISIONED' })
      .expect(400);

    // Valid transitions: PENDING -> VALIDATING -> CONFIGURING -> PROVISIONED
    for (const targetStatus of ['VALIDATING', 'CONFIGURING', 'PROVISIONED'] as const) {
      await request(app.getHttpServer())
        .post(`/api/v1/control-plane/installations/${createdInstallationId}/transition`)
        .set('Cookie', plat.cookie)
        .set('x-csrf-token', plat.csrf)
        .send({ targetStatus, idempotencyKey: `tr-${installKey}-${targetStatus}` })
        .expect(201);
    }

    // Issue Enterprise Dedicated signed license
    const licRes = await request(app.getHttpServer())
      .post('/api/v1/control-plane/licenses/issue')
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({
        organizationId: sandboxOrg.id,
        subscriptionId: subId,
        installationId: createdInstallationId,
        deploymentMode: 'ENTERPRISE_DEDICATED',
        validityDays: 10,
        gracePeriodHours: 48,
      })
      .expect(201);

    const envelope = licRes.body.envelope;
    expect(envelope.signature).toBeTruthy();

    // Cross-tenant verify blocked for Beta ORG_ADMIN
    const betaSession = await loginAs('admin@beta.local');
    await request(app.getHttpServer())
      .post('/api/v1/control-plane/tenant/licenses/verify')
      .set('Cookie', betaSession.cookie)
      .set('x-csrf-token', betaSession.csrf)
      .send({ envelope })
      .expect(403);

    // Offline grace period verification works within +48h
    const expiresMs = Date.parse(envelope.payload.expiresAt);
    const inGraceDate = new Date(expiresMs + 12 * 3600_000).toISOString();
    const graceCheck = await request(app.getHttpServer())
      .post('/api/v1/control-plane/licenses/verify')
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({ envelope, offlineMode: true, installationId: createdInstallationId, evaluationDate: inGraceDate })
      .expect(201);
    expect(graceCheck.body.validForOperation).toBe(true);
    expect(graceCheck.body.outcome).toBe('GRACE_PERIOD');

    // Tampered license rejected
    const tampered = {
      ...envelope,
      payload: { ...envelope.payload, planCode: 'HACKED_PLAN' },
    };
    const tamperCheck = await request(app.getHttpServer())
      .post('/api/v1/control-plane/licenses/verify')
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({ envelope: tampered, offlineMode: true })
      .expect(201);
    expect(tamperCheck.body.validForOperation).toBe(false);
    expect(tamperCheck.body.outcome).toBe('TAMPERED');

    // Heartbeat & offline sync recovery reconciles installation
    const syncRes = await request(app.getHttpServer())
      .post(`/api/v1/control-plane/installations/${createdInstallationId}/sync`)
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({ healthStatus: 'HEALTHY', licenseEnvelope: envelope, offlineSyncRecovery: true })
      .expect(201);
    expect(syncRes.body.licenseReconciliation.outcome).toBe('VALID');

    // Revoke license -> subsequent verification returns REVOKED
    await request(app.getHttpServer())
      .post(`/api/v1/control-plane/licenses/${licRes.body.record.id}/revoke`)
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({ reason: 'Security revocation test' })
      .expect(201);

    const revokedCheck = await request(app.getHttpServer())
      .post('/api/v1/control-plane/licenses/verify')
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({ envelope })
      .expect(201);
    expect(revokedCheck.body.validForOperation).toBe(false);
    expect(revokedCheck.body.outcome).toBe('REVOKED');
  });

  test('Disabling module on ACME installation preserves existing tenant operational records', async () => {
    const plat = await loginAs('platform@core.local');
    const ordersBefore = await prisma.salesOrder.count({ where: { organizationId: orgAId } });

    const instRes = await request(app.getHttpServer())
      .get('/api/v1/control-plane/installations?deploymentMode=ENTERPRISE_DEDICATED')
      .set('Cookie', plat.cookie)
      .expect(200);
    const acmeEnt = instRes.body.data.find(
      (i: { installationKey: string }) => i.installationKey === 'ent-acme-dedicated',
    );
    expect(acmeEnt).toBeTruthy();

    await request(app.getHttpServer())
      .post(`/api/v1/control-plane/installations/${acmeEnt.id}/transition`)
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({
        targetStatus: 'CONFIGURING',
        enabledModules: ['CORE_ADMIN', 'COMMERCIAL', 'FINANCE'],
      })
      .expect(201);

    const ordersAfter = await prisma.salesOrder.count({ where: { organizationId: orgAId } });
    expect(ordersAfter).toBe(ordersBefore);

    await request(app.getHttpServer())
      .post(`/api/v1/control-plane/installations/${acmeEnt.id}/transition`)
      .set('Cookie', plat.cookie)
      .set('x-csrf-token', plat.csrf)
      .send({
        targetStatus: 'PROVISIONED',
        enabledModules: ['CORE_ADMIN', 'COMMERCIAL', 'FINANCE', 'ANALYTICS'],
      })
      .expect(201);
  });

  test('Paginated query endpoints parse numeric page/pageSize and empty optional filters cleanly', async () => {
    const plat = await loginAs('platform@core.local');

    const subs = await request(app.getHttpServer())
      .get('/api/v1/control-plane/subscriptions?page=1&pageSize=12&search=&status=')
      .set('Cookie', plat.cookie)
      .expect(200);
    expect(Array.isArray(subs.body.data)).toBe(true);
    expect(subs.body.meta.page).toBe(1);
    expect(subs.body.meta.pageSize).toBe(12);

    const lics = await request(app.getHttpServer())
      .get('/api/v1/control-plane/licenses?page=1&pageSize=10&search=&status=')
      .set('Cookie', plat.cookie)
      .expect(200);
    expect(Array.isArray(lics.body.data)).toBe(true);

    const insts = await request(app.getHttpServer())
      .get('/api/v1/control-plane/installations?page=1&pageSize=10&deploymentMode=&status=')
      .set('Cookie', plat.cookie)
      .expect(200);
    expect(Array.isArray(insts.body.data)).toBe(true);
  });
});
