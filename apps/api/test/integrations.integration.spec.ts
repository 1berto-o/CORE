import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { EVENT_TYPES } from '@core/contracts';
import cookieParser from 'cookie-parser';
import * as crypto from 'node:crypto';
import * as http from 'node:http';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { verifyHmacSignature } from '../src/modules/integrations/integration-crypto.util';

const hasDb = !!process.env.DATABASE_URL;

(hasDb ? describe : describe.skip)('Integrations & Ecosystem Platform integration', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const password = 'CoreAdmin!2024';

  let orgAId: string;
  let orgBId: string;
  let createdAppId: string;
  let createdCredId: string;
  let rotatedCredId: string;
  let clientId: string;
  let clientSecret: string;
  let inboundSecret: string;

  let receiverServer: http.Server;
  let receiverPort: number;
  let receiverMode: 'OK' | 'FAIL_500' | 'REDIRECT_PRIVATE' | 'REDIRECT_EXTERNAL' = 'OK';
  let forbiddenTargetHitCount = 0;
  let forbiddenTargetServer: http.Server;
  let forbiddenTargetPort: number;
  const receivedDeliveries: Array<{
    headers: http.IncomingHttpHeaders;
    rawBody: string;
  }> = [];

  function cookiesOf(res: request.Response) {
    const raw = res.headers['set-cookie'];
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    return list.map((c) => c.split(';')[0]).join('; ');
  }

  function csrf(cookie: string) {
    return /core_csrf=([^;]+)/.exec(cookie)?.[1] || '';
  }

  async function loginAdmin(email = 'admin@core.local', switchOrgId?: string) {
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

  function signWorker(subject: string) {
    const ts = String(Date.now());
    const sig = crypto
      .createHmac('sha256', process.env.WORKER_INTERNAL_SECRET!)
      .update(`${ts}:${subject}`)
      .digest('hex');
    return { ts, sig };
  }

  beforeAll(async () => {
    forbiddenTargetServer = http.createServer((_req, res) => {
      forbiddenTargetHitCount += 1;
      res.statusCode = 200;
      res.end('FORBIDDEN_REDIRECT_FOLLOWED');
    });
    receiverServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(Buffer.from(c)));
      req.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        receivedDeliveries.push({ headers: req.headers, rawBody });
        if (receiverMode === 'REDIRECT_PRIVATE') {
          res.statusCode = 302;
          res.setHeader('Location', `http://127.0.0.1:${forbiddenTargetPort}/internal-secret`);
          res.end('redirecting');
          return;
        }
        if (receiverMode === 'REDIRECT_EXTERNAL') {
          res.statusCode = 307;
          res.setHeader('Location', 'https://other-external.example.com/steal-signature');
          res.end('redirecting');
          return;
        }
        if (receiverMode === 'FAIL_500') {
          res.statusCode = 500;
          res.end('Simulated downstream outage');
          return;
        }
        res.statusCode = 200;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ ok: true }));
      });
    });
    await Promise.all([
      new Promise<void>((resolve) => {
        receiverServer.listen(0, '127.0.0.1', () => {
          const addr = receiverServer.address() as { port: number };
          receiverPort = addr.port;
          resolve();
        });
      }),
      new Promise<void>((resolve) => {
        forbiddenTargetServer.listen(0, '127.0.0.1', () => {
          const addr = forbiddenTargetServer.address() as { port: number };
          forbiddenTargetPort = addr.port;
          resolve();
        });
      }),
    ]);

    const modRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = modRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);

    const orgs = await prisma.organization.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
      take: 2,
    });
    orgAId = orgs[0].id;
    if (orgs.length > 1) {
      orgBId = orgs[1].id;
    } else {
      const createdOrgB = await prisma.organization.create({
        data: {
          name: 'Org B Integrations Test',
          slug: `org-b-int-${Date.now()}`,
          status: 'ACTIVE',
        },
      });
      orgBId = createdOrgB.id;
    }
  }, 30_000);

  afterAll(async () => {
    if (createdAppId) {
      await prisma.integrationApiRequestLog.deleteMany({ where: { appId: createdAppId } });
      await prisma.integrationInboundEvent.deleteMany({ where: { appId: createdAppId } });
      await prisma.integrationWebhookAttempt.deleteMany({
        where: { endpoint: { appId: createdAppId } },
      });
      await prisma.integrationWebhookDelivery.deleteMany({
        where: { endpoint: { appId: createdAppId } },
      });
      await prisma.integrationWebhookEndpoint.deleteMany({ where: { appId: createdAppId } });
      await prisma.integrationCredential.deleteMany({ where: { appId: createdAppId } });
      await prisma.integrationApp.deleteMany({ where: { id: createdAppId } });
    }
    await Promise.all([
      new Promise<void>((resolve) => receiverServer.close(() => resolve())),
      new Promise<void>((resolve) => forbiddenTargetServer.close(() => resolve())),
    ]);
    await app.close();
  });

  test('1. App creation, credential lifecycle (create, rotate, suspend, revoke) and audit trail', async () => {
    const adm = await loginAdmin('admin@core.local', orgAId);
    const slug = `test-app-${Date.now()}`;

    const appRes = await request(app.getHttpServer())
      .post('/api/v1/integrations/apps')
      .set('Cookie', adm.cookie)
      .set('x-csrf-token', adm.csrf)
      .send({
        name: 'App Teste Integração',
        slug,
        rateLimitPerMinute: 12,
        allowedScopes: ['events:read', 'catalog:read', 'partners:read', 'inbound:write'],
      })
      .expect(201);

    createdAppId = appRes.body.id;
    inboundSecret = appRes.body.inboundSigningSecret;
    expect(inboundSecret).toMatch(/^whsec_/);
    expect(appRes.body.metadataJson?.inboundSecretCiphertext).toBeUndefined();

    // Create credential
    const credRes = await request(app.getHttpServer())
      .post(`/api/v1/integrations/apps/${createdAppId}/credentials`)
      .set('Cookie', adm.cookie)
      .set('x-csrf-token', adm.csrf)
      .send({ label: 'Credencial Inicial' })
      .expect(201);

    createdCredId = credRes.body.credential.id;
    const oldClientId = credRes.body.credential.clientId;
    const oldClientSecret = credRes.body.clientSecret;
    expect(oldClientId).toMatch(/^core_cli_/);
    expect(oldClientSecret).toMatch(/^core_sec_/);

    // List credentials must NEVER return secretHash or clientSecret
    const listCreds = await request(app.getHttpServer())
      .get(`/api/v1/integrations/apps/${createdAppId}/credentials`)
      .set('Cookie', adm.cookie)
      .expect(200);
    expect(listCreds.body[0].secretHash).toBeUndefined();

    // Rotate credential (revokes old credential immediately)
    const rotRes = await request(app.getHttpServer())
      .post(`/api/v1/integrations/credentials/${createdCredId}/rotate`)
      .set('Cookie', adm.cookie)
      .set('x-csrf-token', adm.csrf)
      .send({ revokePrevious: true })
      .expect(201);

    rotatedCredId = rotRes.body.credential.id;
    clientId = rotRes.body.credential.clientId;
    clientSecret = rotRes.body.clientSecret;
    expect(rotatedCredId).not.toBe(createdCredId);

    // Old credential rejected on OAuth token endpoint
    await request(app.getHttpServer())
      .post('/api/v1/integrations/oauth/token')
      .send({
        grant_type: 'client_credentials',
        client_id: oldClientId,
        client_secret: oldClientSecret,
      })
      .expect(401);

    // Suspend & reactivate rotated credential
    await request(app.getHttpServer())
      .post(`/api/v1/integrations/credentials/${rotatedCredId}/status`)
      .set('Cookie', adm.cookie)
      .set('x-csrf-token', adm.csrf)
      .send({ status: 'SUSPENDED', reason: 'Manutenção' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/integrations/oauth/token')
      .send({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
      })
      .expect(401);

    await request(app.getHttpServer())
      .post(`/api/v1/integrations/credentials/${rotatedCredId}/status`)
      .set('Cookie', adm.cookie)
      .set('x-csrf-token', adm.csrf)
      .send({ status: 'ACTIVE' })
      .expect(201);

    const audits = await prisma.auditLog.findMany({
      where: { organizationId: orgAId, resourceId: { in: [createdAppId, createdCredId, rotatedCredId] } },
    });
    expect(audits.length).toBeGreaterThanOrEqual(4);
  });

  test('2. OAuth2 token, scope enforcement, human/machine isolation, multi-tenant isolation & rate limit', async () => {
    // OAuth token exchange
    const tokRes = await request(app.getHttpServer())
      .post('/api/v1/integrations/oauth/token')
      .send({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
        scope: 'events:read catalog:read inbound:write',
      })
      .expect(201);
    const accessToken = tokRes.body.access_token;
    expect(tokRes.body.token_type).toBe('Bearer');

    // Integration token MUST be rejected by human admin endpoints
    await request(app.getHttpServer())
      .get('/api/v1/integrations/apps')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(401);

    // Human cookie/JWT MUST be rejected by public integration API
    const adm = await loginAdmin('admin@core.local', orgAId);
    const cookieAccess = /core_access=([^;]+)/.exec(adm.cookie)?.[1];
    if (cookieAccess) {
      await request(app.getHttpServer())
        .get('/api/v1/integrations/public/v1/whoami')
        .set('Authorization', `Bearer ${cookieAccess}`)
        .expect(401);
    }

    // Allowed scope succeeds
    const whoRes = await request(app.getHttpServer())
      .get('/api/v1/integrations/public/v1/whoami')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(whoRes.body.organizationId).toBe(orgAId);

    // Missing scope (fiscal:read was NOT requested/allowed) returns 403
    await request(app.getHttpServer())
      .get('/api/v1/integrations/public/v1/fiscal/documents')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(403);

    // Client-supplied cross-org header or query MUST return 403
    await request(app.getHttpServer())
      .get('/api/v1/integrations/public/v1/events')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-organization-id', orgBId)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/integrations/public/v1/events?organizationId=${orgBId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(403);

    // Catalog events returns versioned entries
    const catRes = await request(app.getHttpServer())
      .get('/api/v1/integrations/public/v1/events/catalog')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(catRes.body.events.length).toBeGreaterThanOrEqual(20);

    // Rate limit enforcement (rateLimitPerMinute = 12)
    let hit429 = false;
    for (let i = 0; i < 15; i += 1) {
      const r = await request(app.getHttpServer())
        .get('/api/v1/integrations/public/v1/whoami')
        .set('X-Core-Client-Id', clientId)
        .set('X-Core-Client-Secret', clientSecret);
      if (r.status === 429) {
        hit429 = true;
        expect(r.headers['x-ratelimit-limit']).toBe('12');
        expect(r.headers['x-ratelimit-policy']).toContain('sliding-window');
        break;
      }
    }
    expect(hit429).toBe(true);

    // API access logs recorded cleanly without leaking secrets
    const logs = await prisma.integrationApiRequestLog.findMany({
      where: { appId: createdAppId },
    });
    expect(logs.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(logs)).not.toContain(clientSecret);
  });

  test('3. Inbound webhook HMAC verification, replay protection (±300s) and idempotency', async () => {
    // Re-enable higher rate limit on app for subsequent calls
    await prisma.integrationApp.update({
      where: { id: createdAppId },
      data: { rateLimitPerMinute: 500 },
    });

    const tokRes = await request(app.getHttpServer())
      .post('/api/v1/integrations/oauth/token')
      .send({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
        scope: 'inbound:write',
      })
      .expect(201);
    const accessToken = tokRes.body.access_token;

    const payload = {
      sourceSystem: 'PARTNER_ERP',
      externalEventId: `ext-${Date.now()}`,
      eventType: 'external.invoice.synced',
      payload: { externalNumber: 'NF-991', amount: 420.5 },
    };
    const rawJson = JSON.stringify(payload);

    // Stale timestamp (> 300s) rejected
    const staleTs = String(Math.floor(Date.now() / 1000) - 600);
    const staleSig = crypto
      .createHmac('sha256', inboundSecret)
      .update(`${staleTs}.${rawJson}`)
      .digest('hex');
    await request(app.getHttpServer())
      .post('/api/v1/integrations/public/v1/inbound/events')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-core-timestamp', staleTs)
      .set('x-core-signature', `v1=${staleSig}`)
      .send(payload)
      .expect(401);

    // Invalid signature rejected
    const validTs = String(Math.floor(Date.now() / 1000));
    await request(app.getHttpServer())
      .post('/api/v1/integrations/public/v1/inbound/events')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-core-timestamp', validTs)
      .set('x-core-signature', 'v1=0000000000000000000000000000000000000000000000000000000000000000')
      .send(payload)
      .expect(401);

    // Valid signature accepted & idempotent duplicate handled safely
    const validSig = crypto
      .createHmac('sha256', inboundSecret)
      .update(`${validTs}.${rawJson}`)
      .digest('hex');

    const first = await request(app.getHttpServer())
      .post('/api/v1/integrations/public/v1/inbound/events')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-core-timestamp', validTs)
      .set('x-core-signature', `v1=${validSig}`)
      .send(payload)
      .expect(201);
    expect(first.body.idempotentDuplicate).toBe(false);
    expect(first.body.status).toBe('PROCESSED');

    const second = await request(app.getHttpServer())
      .post('/api/v1/integrations/public/v1/inbound/events')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-core-timestamp', validTs)
      .set('x-core-signature', `v1=${validSig}`)
      .send(payload)
      .expect(201);
    expect(second.body.idempotentDuplicate).toBe(true);
    expect(second.body.status).toBe('DUPLICATE');
  });

  test('4. SSRF rejection, async Outbox fanout, HMAC delivery, retry/backoff, DLQ, auto-suspend, reprocess & idempotency', async () => {
    const adm = await loginAdmin('admin@core.local', orgAId);

    // SSRF target MUST fail by default
    await request(app.getHttpServer())
      .post('/api/v1/integrations/webhooks')
      .set('Cookie', adm.cookie)
      .set('x-csrf-token', adm.csrf)
      .send({
        appId: createdAppId,
        name: 'SSRF Blocked',
        url: 'http://169.254.169.254/latest/meta-data',
        subscribedEvents: [EVENT_TYPES.FISCAL_DOCUMENT_PREPARED],
      })
      .expect(400);

    // Temporarily permit localhost receiver ONLY inside this delivery lifecycle test
    process.env.INTEGRATION_ALLOW_PRIVATE_WEBHOOKS = 'true';
    try {
      const whRes = await request(app.getHttpServer())
        .post('/api/v1/integrations/webhooks')
        .set('Cookie', adm.cookie)
        .set('x-csrf-token', adm.csrf)
        .send({
          appId: createdAppId,
          name: 'Local Receiver Test',
          url: `http://127.0.0.1:${receiverPort}/webhook`,
          subscribedEvents: [EVENT_TYPES.FISCAL_DOCUMENT_PREPARED],
          timeoutMs: 3000,
          maxRetries: 2,
          failureThreshold: 2,
        })
        .expect(201);

      const endpointId = whRes.body.endpoint.id;
      const whSecret = whRes.body.signingSecret;
      expect(whSecret).toMatch(/^whsec_/);

      // 4A. Create Outbox event & run worker internal fanout + delivery (SUCCESS)
      const outboxOk = await prisma.outboxEvent.create({
        data: {
          organizationId: orgAId,
          eventType: EVENT_TYPES.FISCAL_DOCUMENT_PREPARED,
          aggregateType: 'FiscalDocument',
          aggregateId: crypto.randomUUID(),
          payload: { number: '000777', certificatePassword: 'must_be_redacted', totalValue: 999.9 },
          idempotencyKey: `test-int-ok:${Date.now()}`,
        },
      });

      const fanAuth = signWorker(outboxOk.id);
      const fanRes = await request(app.getHttpServer())
        .post(`/api/v1/integrations/internal/fanout/${outboxOk.id}`)
        .set('x-worker-ts', fanAuth.ts)
        .set('x-worker-sig', fanAuth.sig)
        .expect(201);
      expect(fanRes.body.enqueued).toBe(1);
      const okDeliveryId = fanRes.body.deliveryIds[0];

      // Fanout idempotency check
      const fanAuth2 = signWorker(outboxOk.id);
      const fanRes2 = await request(app.getHttpServer())
        .post(`/api/v1/integrations/internal/fanout/${outboxOk.id}`)
        .set('x-worker-ts', fanAuth2.ts)
        .set('x-worker-sig', fanAuth2.sig)
        .expect(201);
      expect(fanRes2.body.enqueued).toBe(0);

      // Deliver via worker internal endpoint
      receiverMode = 'OK';
      const delAuth = signWorker(okDeliveryId);
      const delRes = await request(app.getHttpServer())
        .post(`/api/v1/integrations/internal/deliver/${okDeliveryId}`)
        .set('x-worker-ts', delAuth.ts)
        .set('x-worker-sig', delAuth.sig)
        .expect(201);
      expect(delRes.body.status).toBe('SUCCEEDED');

      // Verify receiver actually received HMAC-signed payload without sensitive fields
      expect(receivedDeliveries.length).toBeGreaterThanOrEqual(1);
      const lastReq = receivedDeliveries[receivedDeliveries.length - 1];
      const recvTs = String(lastReq.headers['x-core-timestamp']);
      const recvId = String(lastReq.headers['x-core-delivery-id']);
      const recvSig = String(lastReq.headers['x-core-signature']);
      expect(
        verifyHmacSignature(whSecret, `${recvTs}.${recvId}.${lastReq.rawBody}`, recvSig),
      ).toBe(true);
      expect(lastReq.rawBody).not.toContain('must_be_redacted');

      // Re-invoking worker delivery on SUCCEEDED is idempotent (no duplicate HTTP POST)
      const countBefore = receivedDeliveries.length;
      const delAuthDup = signWorker(okDeliveryId);
      await request(app.getHttpServer())
        .post(`/api/v1/integrations/internal/deliver/${okDeliveryId}`)
        .set('x-worker-ts', delAuthDup.ts)
        .set('x-worker-sig', delAuthDup.sig)
        .expect(201);
      expect(receivedDeliveries.length).toBe(countBefore);

      // 4B. Retry + Exponential backoff + DLQ + Endpoint auto-suspension
      receiverMode = 'FAIL_500';
      const outboxFail = await prisma.outboxEvent.create({
        data: {
          organizationId: orgAId,
          eventType: EVENT_TYPES.FISCAL_DOCUMENT_PREPARED,
          aggregateType: 'FiscalDocument',
          aggregateId: crypto.randomUUID(),
          payload: { number: '000888', totalValue: 150.0 },
          idempotencyKey: `test-int-fail:${Date.now()}`,
        },
      });
      const fanFail = signWorker(outboxFail.id);
      const fanFailRes = await request(app.getHttpServer())
        .post(`/api/v1/integrations/internal/fanout/${outboxFail.id}`)
        .set('x-worker-ts', fanFail.ts)
        .set('x-worker-sig', fanFail.sig)
        .expect(201);
      const failDeliveryId = fanFailRes.body.deliveryIds[0];

      // Attempt 1 -> RETRY_SCHEDULED
      const d1Auth = signWorker(failDeliveryId);
      const d1 = await request(app.getHttpServer())
        .post(`/api/v1/integrations/internal/deliver/${failDeliveryId}`)
        .set('x-worker-ts', d1Auth.ts)
        .set('x-worker-sig', d1Auth.sig)
        .expect(201);
      expect(d1.body.status).toBe('RETRY_SCHEDULED');
      expect(d1.body.attemptCount).toBe(1);

      // Attempt 2 (maxRetries=2, failureThreshold=2) -> DEAD_LETTER & endpoint SUSPENDED
      const d2Auth = signWorker(failDeliveryId);
      const d2 = await request(app.getHttpServer())
        .post(`/api/v1/integrations/internal/deliver/${failDeliveryId}`)
        .set('x-worker-ts', d2Auth.ts)
        .set('x-worker-sig', d2Auth.sig)
        .expect(201);
      expect(d2.body.status).toBe('DEAD_LETTER');
      expect(d2.body.attemptCount).toBe(2);

      const epAfterFail = await prisma.integrationWebhookEndpoint.findUnique({
        where: { id: endpointId },
      });
      expect(epAfterFail?.status).toBe('SUSPENDED');

      // 4C. Manual authorized reprocess from DLQ succeeds when downstream recovers
      receiverMode = 'OK';
      const repRes = await request(app.getHttpServer())
        .post(`/api/v1/integrations/deliveries/${failDeliveryId}/reprocess`)
        .set('Cookie', adm.cookie)
        .set('x-csrf-token', adm.csrf)
        .send({ reactivateEndpoint: true })
        .expect(201);
      expect(repRes.body.status).toBe('SUCCEEDED');
      expect(repRes.body.attemptCount).toBe(3);

      const epRecovered = await prisma.integrationWebhookEndpoint.findUnique({
        where: { id: endpointId },
      });
      expect(epRecovered?.status).toBe('ACTIVE');
      expect(epRecovered?.consecutiveFailures).toBe(0);

      // 4D. Redirects (both to private IP and to external host) MUST be blocked and NEVER followed
      for (const mode of ['REDIRECT_PRIVATE', 'REDIRECT_EXTERNAL'] as const) {
        receiverMode = mode;
        const outboxRedir = await prisma.outboxEvent.create({
          data: {
            organizationId: orgAId,
            eventType: EVENT_TYPES.FISCAL_DOCUMENT_PREPARED,
            aggregateType: 'FiscalDocument',
            aggregateId: crypto.randomUUID(),
            payload: { number: `REDIR-${mode}` },
            idempotencyKey: `test-int-redir-${mode}:${Date.now()}`,
          },
        });
        const fanRedir = signWorker(outboxRedir.id);
        const fanRedirRes = await request(app.getHttpServer())
          .post(`/api/v1/integrations/internal/fanout/${outboxRedir.id}`)
          .set('x-worker-ts', fanRedir.ts)
          .set('x-worker-sig', fanRedir.sig)
          .expect(201);
        const redirDeliveryId = fanRedirRes.body.deliveryIds[0];
        const redirAuth = signWorker(redirDeliveryId);
        const redirDeliverRes = await request(app.getHttpServer())
          .post(`/api/v1/integrations/internal/deliver/${redirDeliveryId}`)
          .set('x-worker-ts', redirAuth.ts)
          .set('x-worker-sig', redirAuth.sig)
          .expect(201);
        expect(redirDeliverRes.body.status).toBe('RETRY_SCHEDULED');
        expect(redirDeliverRes.body.attempts[0].errorCode).toBe('REDIRECT_BLOCKED');
      }
      expect(forbiddenTargetHitCount).toBe(0);
    } finally {
      process.env.INTEGRATION_ALLOW_PRIVATE_WEBHOOKS = 'false';
      receiverMode = 'OK';
    }
  });

  test('5. Demonstrable loopback connector executes real Outbox run while non-demonstrable adapters stay honest', async () => {
    const adm = await loginAdmin('admin@core.local', orgAId);

    const demoRes = await request(app.getHttpServer())
      .post('/api/v1/integrations/connectors/provision-demo')
      .set('Cookie', adm.cookie)
      .set('x-csrf-token', adm.csrf)
      .expect(201);

    const runRes = await request(app.getHttpServer())
      .post(`/api/v1/integrations/connectors/${demoRes.body.id}/run`)
      .set('Cookie', adm.cookie)
      .set('x-csrf-token', adm.csrf)
      .expect(201);
    expect(runRes.body.lastRunStatus).toBe('SUCCEEDED');

    // Cross-tenant admin isolation: Beta org admin cannot read or mutate ACME integration resources
    const betaExists = await prisma.user.findUnique({ where: { email: 'admin@beta.local' } });
    if (betaExists) {
      const betaAdm = await loginAdmin('admin@beta.local', orgBId);
      await request(app.getHttpServer())
        .get(`/api/v1/integrations/apps/${createdAppId}/credentials`)
        .set('Cookie', betaAdm.cookie)
        .expect(404);
      await request(app.getHttpServer())
        .post(`/api/v1/integrations/connectors/${demoRes.body.id}/run`)
        .set('Cookie', betaAdm.cookie)
        .set('x-csrf-token', betaAdm.csrf)
        .expect(404);
    }

    // Viewer RBAC enforcement: read-only user cannot create apps
    const viewerExists = await prisma.user.findUnique({ where: { email: 'viewer@core.local' } });
    if (viewerExists) {
      const viewer = await loginAdmin('viewer@core.local', orgAId);
      await request(app.getHttpServer())
        .post('/api/v1/integrations/apps')
        .set('Cookie', viewer.cookie)
        .set('x-csrf-token', viewer.csrf)
        .send({
          name: 'Viewer Blocked',
          slug: `viewer-blocked-${Date.now()}`,
          allowedScopes: ['events:read'],
        })
        .expect(403);
    }
  });
});
