import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as https from 'node:https';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { IntegrationRateLimitService } from '../src/modules/integrations/integration-rate-limit.service';
import {
  decryptIntegrationSecret,
  encryptIntegrationSecret,
  generateClientSecret,
  generateWebhookSecret,
  hashClientSecret,
  signWebhookPayload,
  verifyClientSecret,
  verifyHmacSignature,
} from '../src/modules/integrations/integration-crypto.util';
import {
  buildExternalEventEnvelope,
  redactSensitiveKeys,
  validateCatalogCompatibility,
} from '../src/modules/integrations/event-catalog';
import {
  classifyWebhookTransportError,
  dispatchPinnedWebhookRequest,
  isPrivateOrReservedIp,
  resolveAndValidateWebhookTarget,
  SsrfValidationError,
  validateWebhookRedirectHop,
  validateWebhookTargetUrl,
} from '../src/modules/integrations/ssrf-guard';

function generateSelfSignedCert(): { key: string; cert: string } {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'core-tls-test-'));
  try {
    const keyPath = path.join(tmpDir, 'key.pem');
    const certPath = path.join(tmpDir, 'cert.pem');
    execSync(
      `openssl req -x509 -newkey rsa:2048 -nodes -keyout "${keyPath}" -out "${certPath}" -days 1 -subj "/CN=wrong-host.example.com"`,
      { stdio: 'ignore' },
    );
    return {
      key: fs.readFileSync(keyPath, 'utf8'),
      cert: fs.readFileSync(certPath, 'utf8'),
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

describe('Integrations platform unit specs', () => {
  test('credential hashing & AES-256-GCM secret encryption round-trip', () => {
    const secret = generateClientSecret();
    const hash = hashClientSecret(secret);
    expect(hash).not.toBe(secret);
    expect(verifyClientSecret(secret, hash)).toBe(true);
    expect(verifyClientSecret(`${secret}x`, hash)).toBe(false);

    const whSecret = generateWebhookSecret();
    const masterKey = 'unit-test-master-key-min-32-characters-long';
    const cipher = encryptIntegrationSecret(whSecret, masterKey);
    expect(cipher).not.toContain(whSecret);
    expect(decryptIntegrationSecret(cipher, masterKey)).toBe(whSecret);
  });

  test('HMAC webhook signing & constant-time verification rejects tampering', () => {
    const whSecret = generateWebhookSecret();
    const ts = '1764700000';
    const deliveryId = '11111111-1111-1111-1111-111111111111';
    const body = JSON.stringify({ eventType: 'sales_order.confirmed', total: 100 });

    const sig = signWebhookPayload(whSecret, ts, deliveryId, body);
    expect(sig.startsWith('v1=')).toBe(true);
    expect(verifyHmacSignature(whSecret, `${ts}.${deliveryId}.${body}`, sig)).toBe(true);
    expect(verifyHmacSignature(whSecret, `${ts}.${deliveryId}.${body}!`, sig)).toBe(false);
    expect(verifyHmacSignature('wrong-secret', `${ts}.${deliveryId}.${body}`, sig)).toBe(false);
  });

  test('IP classifier blocks loopback, RFC1918, CGNAT, link-local, ULA, and IPv4-mapped IPv6 (dotted & hex)', () => {
    // Blocked IPv4
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('127.255.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('10.12.0.5')).toBe(true);
    expect(isPrivateOrReservedIp('172.16.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('172.31.255.254')).toBe(true);
    expect(isPrivateOrReservedIp('192.168.1.10')).toBe(true);
    expect(isPrivateOrReservedIp('100.64.0.1')).toBe(true); // CGNAT
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true); // Link-local / Metadata
    expect(isPrivateOrReservedIp('0.0.0.0')).toBe(true);
    expect(isPrivateOrReservedIp('224.0.0.1')).toBe(true); // Multicast

    // Blocked IPv6 & IPv4-mapped IPv6
    expect(isPrivateOrReservedIp('::1')).toBe(true);
    expect(isPrivateOrReservedIp('::')).toBe(true);
    expect(isPrivateOrReservedIp('fc00::1')).toBe(true);
    expect(isPrivateOrReservedIp('fd12:3456:789a::1')).toBe(true);
    expect(isPrivateOrReservedIp('fe80::1')).toBe(true);
    expect(isPrivateOrReservedIp('fe9f::1')).toBe(true); // fe80::/10 beyond fe80:
    expect(isPrivateOrReservedIp('fe80::1%eth0')).toBe(true); // Zone ID rejected
    expect(isPrivateOrReservedIp('ff02::1')).toBe(true); // Multicast
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:10.0.0.5')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:7f00:1')).toBe(true); // Hex IPv4-mapped 127.0.0.1
    expect(isPrivateOrReservedIp('::ffff:a9fe:a9fe')).toBe(true); // Hex IPv4-mapped 169.254.169.254
    expect(isPrivateOrReservedIp('2001:db8::1')).toBe(true); // Documentation
    expect(isPrivateOrReservedIp('2002:7f00:0001::')).toBe(true); // 6to4 tunnel

    // Public IPs allowed
    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false);
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);
    expect(isPrivateOrReservedIp('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
    expect(isPrivateOrReservedIp('::ffff:0808:0808')).toBe(false);
  });

  test('SSRF guard blocks localhost, .local, .internal, credentials, HTTP in prod, mixed public/private DNS, and DNS failures', async () => {
    const blockedUrls = [
      'http://localhost/hook',
      'https://sub.localhost/hook',
      'http://127.0.0.1/hook',
      'http://[::1]/hook',
      'http://[::ffff:127.0.0.1]/hook',
      'http://[::ffff:7f00:1]/hook',
      'http://10.0.0.8/hook',
      'http://172.16.4.10/hook',
      'http://192.168.10.20/hook',
      'http://169.254.169.254/latest/meta-data',
      'https://internal-service.local/hook',
      'https://metadata.google.internal/computeMetadata/v1',
      'https://secret-api.internal/hook',
      'https://user:pass@partner.example.com/hook',
    ];

    for (const url of blockedUrls) {
      await expect(
        validateWebhookTargetUrl(url, { allowPrivate: false, isProduction: false }),
      ).rejects.toThrow(SsrfValidationError);
    }

    // HTTP rejected in production
    await expect(
      validateWebhookTargetUrl('http://8.8.8.8/hook', {
        allowPrivate: false,
        isProduction: true,
      }),
    ).rejects.toThrow(SsrfValidationError);

    // DNS returning both public AND private IPs must reject the entire target
    await expect(
      resolveAndValidateWebhookTarget('https://dual-stack.partner.example/hook', {
        allowPrivate: false,
        isProduction: true,
        requireDnsResolution: true,
        dnsLookup: async () => [
          { address: '93.184.216.34', family: 4 },
          { address: '10.20.0.15', family: 4 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'SSRF_DNS_PRIVATE_IP' });

    // DNS returning public IPv4 + private IPv6 must reject
    await expect(
      resolveAndValidateWebhookTarget('https://mixed-v6.partner.example/hook', {
        allowPrivate: false,
        isProduction: true,
        requireDnsResolution: true,
        dnsLookup: async () => [
          { address: '93.184.216.34', family: 4 },
          { address: 'fd00::10', family: 6 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'SSRF_DNS_PRIVATE_IP' });

    // DNS failure fails closed when requireDnsResolution=true
    await expect(
      resolveAndValidateWebhookTarget('https://unresolvable.partner.example/hook', {
        allowPrivate: false,
        isProduction: true,
        requireDnsResolution: true,
        dnsLookup: async () => {
          throw new Error('ENOTFOUND');
        },
      }),
    ).rejects.toMatchObject({ code: 'DNS_RESOLUTION_FAILED' });

    const ok = await validateWebhookTargetUrl('https://8.8.8.8/webhooks/core', {
      allowPrivate: false,
      isProduction: true,
    });
    expect(ok.hostname).toBe('8.8.8.8');
  });

  test('DNS rebinding & proxy bypass defense: pinned socket executes single DNS lookup and ignores HTTP_PROXY', async () => {
    const server = http.createServer((req, res) => {
      res.statusCode = 200;
      res.end(JSON.stringify({ hostHeader: req.headers.host, ok: true }));
    });
    const proxyTrap = http.createServer((_req, res) => {
      res.statusCode = 599;
      res.end('PROXY_SHOULD_NEVER_BE_CALLED');
    });

    await Promise.all([
      new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r())),
      new Promise<void>((r) => proxyTrap.listen(0, '127.0.0.1', () => r())),
    ]);

    const port = (server.address() as { port: number }).port;
    const proxyPort = (proxyTrap.address() as { port: number }).port;
    const prevHttpProxy = process.env.HTTP_PROXY;
    const prevHttpsProxy = process.env.HTTPS_PROXY;

    try {
      process.env.HTTP_PROXY = `http://127.0.0.1:${proxyPort}`;
      process.env.HTTPS_PROXY = `http://127.0.0.1:${proxyPort}`;

      let lookupCalls = 0;
      const dnsLookup = async () => {
        lookupCalls += 1;
        // Simulate DNS flipping to private/other IP on any hypothetical 2nd lookup
        if (lookupCalls === 1) {
          return [{ address: '127.0.0.1', family: 4 as const }];
        }
        return [{ address: '169.254.169.254', family: 4 as const }];
      };

      const target = await resolveAndValidateWebhookTarget(
        `http://rebind-test.example.test:${port}/hook`,
        {
          allowPrivate: true,
          isProduction: false,
          requireDnsResolution: true,
          dnsLookup,
        },
      );

      const res = await dispatchPinnedWebhookRequest({
        target,
        headers: { 'Content-Type': 'application/json' },
        body: '{"ping":true}',
        timeoutMs: 2000,
        allowPrivate: true,
      });

      expect(res.statusCode).toBe(200);
      expect(res.pinnedIp).toBe('127.0.0.1');
      expect(lookupCalls).toBe(1); // Socket NEVER re-queried DNS!
      expect(JSON.parse(res.body).hostHeader).toBe(`rebind-test.example.test:${port}`);

      // Second attempt re-evaluates DNS under strict allowPrivate=false -> immediately blocks flipped IP!
      await expect(
        resolveAndValidateWebhookTarget(`https://rebind-test.example.test:${port}/hook`, {
          allowPrivate: false,
          isProduction: true,
          requireDnsResolution: true,
          dnsLookup,
        }),
      ).rejects.toMatchObject({ code: 'SSRF_DNS_PRIVATE_IP' });
    } finally {
      if (prevHttpProxy === undefined) delete process.env.HTTP_PROXY;
      else process.env.HTTP_PROXY = prevHttpProxy;
      if (prevHttpsProxy === undefined) delete process.env.HTTPS_PROXY;
      else process.env.HTTPS_PROXY = prevHttpsProxy;
      await Promise.all([
        new Promise<void>((r) => server.close(() => r())),
        new Promise<void>((r) => proxyTrap.close(() => r())),
      ]);
    }
  });

  test('Pinned transport enforces timeout, rejects invalid TLS certificate, and redirect validator blocks private/downgrade redirects', async () => {
    // 1. Timeout test
    const slowServer = http.createServer((_req, res) => {
      setTimeout(() => {
        res.statusCode = 200;
        res.end('too late');
      }, 900);
    });
    await new Promise<void>((r) => slowServer.listen(0, '127.0.0.1', () => r()));
    const slowPort = (slowServer.address() as { port: number }).port;

    try {
      const target = await resolveAndValidateWebhookTarget(`http://127.0.0.1:${slowPort}/slow`, {
        allowPrivate: true,
        isProduction: false,
        requireDnsResolution: true,
      });
      let caught: unknown;
      try {
        await dispatchPinnedWebhookRequest({
          target,
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
          timeoutMs: 150,
          allowPrivate: true,
        });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeTruthy();
      expect(classifyWebhookTransportError(caught).code).toBe('TIMEOUT');
    } finally {
      await new Promise<void>((r) => slowServer.close(() => r()));
    }

    // 2. Invalid TLS certificate test (must NOT disable rejectUnauthorized)
    const { key, cert } = generateSelfSignedCert();
    const tlsServer = https.createServer({ key, cert }, (_req, res) => {
      res.statusCode = 200;
      res.end('ok');
    });
    await new Promise<void>((r) => tlsServer.listen(0, '127.0.0.1', () => r()));
    const tlsPort = (tlsServer.address() as { port: number }).port;

    try {
      const target = await resolveAndValidateWebhookTarget(`https://127.0.0.1:${tlsPort}/tls`, {
        allowPrivate: true,
        isProduction: false,
        requireDnsResolution: true,
      });
      let caughtTls: unknown;
      try {
        await dispatchPinnedWebhookRequest({
          target,
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
          timeoutMs: 2000,
          allowPrivate: true,
        });
      } catch (err) {
        caughtTls = err;
      }
      expect(caughtTls).toBeTruthy();
      expect(classifyWebhookTransportError(caughtTls).code).toBe('TLS_ERROR');
    } finally {
      await new Promise<void>((r) => tlsServer.close(() => r()));
    }

    // 3. Redirect validator blocks private IP target, HTTPS->HTTP downgrade, and excessive hops
    const baseUrl = new URL('https://partner.example.com/hook');
    await expect(
      validateWebhookRedirectHop({
        currentUrl: baseUrl,
        locationHeader: 'https://169.254.169.254/latest/meta-data',
        hopNumber: 1,
        maxRedirects: 2,
        options: { allowPrivate: false, isProduction: true },
      }),
    ).rejects.toMatchObject({ code: 'SSRF_IP_BLOCKED' });

    await expect(
      validateWebhookRedirectHop({
        currentUrl: baseUrl,
        locationHeader: 'http://other.partner.example/downgraded',
        hopNumber: 1,
        maxRedirects: 2,
        options: { allowPrivate: false, isProduction: true },
      }),
    ).rejects.toMatchObject({ code: 'REDIRECT_DOWNGRADE_BLOCKED' });

    await expect(
      validateWebhookRedirectHop({
        currentUrl: baseUrl,
        locationHeader: 'https://other.partner.example/ok',
        hopNumber: 3,
        maxRedirects: 2,
        options: { allowPrivate: false, isProduction: true },
      }),
    ).rejects.toMatchObject({ code: 'REDIRECT_LIMIT' });
  });

  test('event catalog validates versioned contracts and strips sensitive fields', () => {
    const compat = validateCatalogCompatibility();
    expect(compat.valid).toBe(true);
    expect(compat.issues).toEqual([]);
    expect(compat.count).toBeGreaterThanOrEqual(20);

    const cleaned = redactSensitiveKeys({
      orderId: 'abc',
      passwordHash: 'secret',
      nested: { clientSecret: '123', amount: 42 },
    }) as Record<string, unknown>;
    expect(cleaned.orderId).toBe('abc');
    expect(cleaned.passwordHash).toBeUndefined();
    expect((cleaned.nested as Record<string, unknown>).clientSecret).toBeUndefined();
    expect((cleaned.nested as Record<string, unknown>).amount).toBe(42);

    const envelope = buildExternalEventEnvelope({
      eventId: 'evt-1',
      eventType: 'fiscal.document.prepared',
      occurredAt: new Date('2026-12-02T12:00:00Z'),
      organizationId: 'org-1',
      correlationId: 'corr-1',
      aggregateType: 'FiscalDocument',
      aggregateId: 'doc-1',
      payload: { certificatePassword: 'hidden', totalValue: 500 },
    });
    expect(envelope.eventVersion).toBe('v1');
    expect((envelope.data as Record<string, unknown>).certificatePassword).toBeUndefined();
    expect((envelope.data as Record<string, unknown>).totalValue).toBe(500);
  });

  test('Sliding-window rate limiter enforces strict cap and handles Redis-unavailable fallback cleanly', async () => {
    const mockConfig = {
      get: () => undefined,
    } as unknown as ConfigService;
    const prevRedis = process.env.REDIS_URL;
    delete process.env.REDIS_URL;
    try {
      const limiter = new IntegrationRateLimitService(mockConfig);
      const r1 = await limiter.consume('org-sw', 'app-sw', 3);
      const r2 = await limiter.consume('org-sw', 'app-sw', 3);
      const r3 = await limiter.consume('org-sw', 'app-sw', 3);
      const r4 = await limiter.consume('org-sw', 'app-sw', 3);

      expect(r1.allowed).toBe(true);
      expect(r1.remaining).toBe(2);
      expect(r1.backend).toBe('memory_fallback');
      expect(r2.allowed).toBe(true);
      expect(r3.allowed).toBe(true);
      expect(r3.remaining).toBe(0);
      expect(r4.allowed).toBe(false);
      expect(r4.remaining).toBe(0);

      // Token endpoint rate limiter isolates per clientId
      const t1 = await limiter.consumeTokenEndpoint('cli_a', 1);
      const t2 = await limiter.consumeTokenEndpoint('cli_a', 1);
      const tb = await limiter.consumeTokenEndpoint('cli_b', 1);
      expect(t1.allowed).toBe(true);
      expect(t2.allowed).toBe(false);
      expect(tb.allowed).toBe(true);
      await limiter.onModuleDestroy();
    } finally {
      if (prevRedis !== undefined) process.env.REDIS_URL = prevRedis;
    }
  });

  test('Production rate limiter fails closed (503) when Redis is unavailable or broken', async () => {
    const prodConfigNoRedis = {
      get: (k: string) => (k === 'app.nodeEnv' ? 'production' : undefined),
    } as unknown as ConfigService;
    const prevRedis = process.env.REDIS_URL;
    delete process.env.REDIS_URL;

    try {
      const limiterNoRedis = new IntegrationRateLimitService(prodConfigNoRedis);
      await expect(limiterNoRedis.consume('org-prod', 'app-prod', 100)).rejects.toThrow(
        ServiceUnavailableException,
      );
      await expect(limiterNoRedis.consumeTokenEndpoint('cli_prod', 60)).rejects.toThrow(
        ServiceUnavailableException,
      );
      await limiterNoRedis.onModuleDestroy();

      // Also fail closed in production if Redis endpoint is unreachable
      const prodConfigDeadRedis = {
        get: (k: string) =>
          k === 'app.nodeEnv'
            ? 'production'
            : k === 'redis.url'
              ? 'redis://127.0.0.1:63999'
              : undefined,
      } as unknown as ConfigService;
      const limiterDeadRedis = new IntegrationRateLimitService(prodConfigDeadRedis);
      await expect(limiterDeadRedis.consume('org-prod', 'app-prod', 100)).rejects.toThrow(
        ServiceUnavailableException,
      );
      await limiterDeadRedis.onModuleDestroy();
    } finally {
      if (prevRedis !== undefined) process.env.REDIS_URL = prevRedis;
    }
  });

  test('SSRF multi-IP failover connects to second validated IP on ECONNREFUSED without extra DNS and respects TLS/timeout rules', async () => {
    // 1. Bind a closed ephemeral port so IP1 (127.0.0.2) returns ECONNREFUSED immediately
    const closedProbe = net.createServer();
    await new Promise<void>((resolve) => closedProbe.listen(0, '127.0.0.1', () => resolve()));
    const closedPort = (closedProbe.address() as net.AddressInfo).port;
    await new Promise<void>((resolve) => closedProbe.close(() => resolve()));

    // 2. Bind live HTTP server on 127.0.0.1 on a known port, and test failover from 127.0.0.2 -> 127.0.0.1 on SAME port
    // Note: 127.0.0.2 won't listen on livePort, so connecting to 127.0.0.2:livePort returns ECONNREFUSED on Linux loopback,
    // and failover hits 127.0.0.1:livePort cleanly!
    const receivedHosts: string[] = [];
    const liveServer = http.createServer((req, res) => {
      receivedHosts.push(req.headers.host || '');
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => liveServer.listen(0, '127.0.0.1', () => resolve()));
    const livePort = (liveServer.address() as net.AddressInfo).port;
    void closedPort;

    try {
      let dnsCalls = 0;
      const target = await resolveAndValidateWebhookTarget(
        `http://multi.partner.example:${livePort}/hook`,
        {
          allowPrivate: true,
          isProduction: false,
          requireDnsResolution: true,
          dnsLookup: async () => {
            dnsCalls += 1;
            return [
              { address: '127.0.0.2', family: 4 },
              { address: '127.0.0.1', family: 4 },
            ];
          },
        },
      );

      const res = await dispatchPinnedWebhookRequest({
        target,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ test: 'failover' }),
        timeoutMs: 3000,
        allowPrivate: true,
      });
      expect(dnsCalls).toBe(1);
      expect(res.statusCode).toBe(200);
      expect(res.pinnedIp).toBe('127.0.0.1');
      expect(res.attemptedIps).toEqual(['127.0.0.2', '127.0.0.1']);
      expect(receivedHosts).toEqual([`multi.partner.example:${livePort}`]);
    } finally {
      await new Promise<void>((resolve) => liveServer.close(() => resolve()));
    }

    // 3. TLS certificate mismatch on IP1 must NOT fail over to IP2
    const { key, cert } = generateSelfSignedCert();
    const badTlsServer = https.createServer({ key, cert }, (_req, res) => {
      res.writeHead(200);
      res.end('ok');
    });
    await new Promise<void>((resolve) => badTlsServer.listen(0, '127.0.0.1', () => resolve()));
    const tlsPort = (badTlsServer.address() as net.AddressInfo).port;

    const okFallbackCalls: number[] = [];
    const secondServer = https.createServer({ key, cert }, (_req, res) => {
      okFallbackCalls.push(1);
      res.writeHead(200);
      res.end('ok');
    });
    await new Promise<void>((resolve) => secondServer.listen(0, '127.0.0.2', () => resolve())).catch(
      () => undefined,
    );

    try {
      const tlsTarget = await resolveAndValidateWebhookTarget(
        `https://expected.partner.example:${tlsPort}/hook`,
        {
          allowPrivate: true,
          isProduction: false,
          requireDnsResolution: true,
          dnsLookup: async () => [
            { address: '127.0.0.1', family: 4 },
            { address: '127.0.0.2', family: 4 },
          ],
        },
      );
      let caughtTlsErr: unknown = null;
      try {
        await dispatchPinnedWebhookRequest({
          target: tlsTarget,
          headers: { 'content-type': 'application/json' },
          body: '{}',
          timeoutMs: 3000,
          allowPrivate: true,
        });
      } catch (err) {
        caughtTlsErr = err;
      }
      expect(caughtTlsErr).not.toBeNull();
      expect(classifyWebhookTransportError(caughtTlsErr).code).toBe('TLS_ERROR');
      expect(okFallbackCalls.length).toBe(0);
    } finally {
      await new Promise<void>((resolve) => badTlsServer.close(() => resolve()));
      await new Promise<void>((resolve) => secondServer.close(() => resolve()));
    }
  });
});
