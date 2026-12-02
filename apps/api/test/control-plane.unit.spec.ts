import { SignedLicensePayload } from '@core/contracts';
import { validateEnv } from '../src/config/env.validation';
import {
  canonicalJson,
  signLicensePayload,
  verifyLicenseEnvelope,
} from '../src/modules/control-plane/license-crypto.util';
import { ALLOWED_INSTALLATION_TRANSITIONS } from '../src/modules/control-plane/provisioning-adapter.interface';

describe('Control Plane unit tests (crypto licensing, key rotation, env validation, state machine)', () => {
  const secretV1 = 'test-control-plane-signing-secret-v1-min32chars';
  const secretV2 = 'test-control-plane-signing-secret-v2-min32chars';

  function samplePayload(overrides?: Partial<SignedLicensePayload>): SignedLicensePayload {
    return {
      schemaVersion: 1,
      licenseNumber: 'LIC-2026-UNIT01',
      organizationId: '11111111-1111-1111-1111-111111111111',
      organizationSlug: 'acme-demo',
      installationId: '22222222-2222-2222-2222-222222222222',
      installationKey: 'ent-acme-dedicated',
      subscriptionId: '33333333-3333-3333-3333-333333333333',
      planCode: 'CORE_ENTERPRISE',
      deploymentMode: 'ENTERPRISE_DEDICATED',
      coreVersion: '1.15.0',
      modules: ['CORE_ADMIN', 'COMMERCIAL', 'FINANCE', 'FISCAL'],
      limits: { maxUsers: 200, maxCompanies: 10 },
      issuedAt: '2026-12-01T00:00:00.000Z',
      expiresAt: '2026-12-10T00:00:00.000Z',
      gracePeriodHours: 72,
      ...overrides,
    };
  }

  test('canonicalJson sorts nested keys deterministically', () => {
    const a = { b: 1, a: { y: 2, x: 1 } };
    const b = { a: { x: 1, y: 2 }, b: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
  });

  test('signs and verifies valid license, grace period, expiration, revocation, tampering and key rotation', () => {
    const payload = samplePayload();
    const envelope = signLicensePayload(payload, 'cp-key-v1', secretV1);

    // 1. Valid before expiration
    const ok = verifyLicenseEnvelope(envelope, { currentSecret: secretV1 }, {
      now: new Date('2026-12-05T12:00:00.000Z'),
      expectedOrganizationId: payload.organizationId,
    });
    expect(ok.validForOperation).toBe(true);
    expect(ok.outcome).toBe('VALID');
    expect(ok.inGracePeriod).toBe(false);

    // 2. Grace period (within +72h after expiresAt)
    const grace = verifyLicenseEnvelope(envelope, { currentSecret: secretV1 }, {
      now: new Date('2026-12-11T12:00:00.000Z'),
    });
    expect(grace.validForOperation).toBe(true);
    expect(grace.outcome).toBe('GRACE_PERIOD');
    expect(grace.inGracePeriod).toBe(true);

    // 3. Expired beyond grace period (> +72h)
    const expired = verifyLicenseEnvelope(envelope, { currentSecret: secretV1 }, {
      now: new Date('2026-12-14T01:00:00.000Z'),
    });
    expect(expired.validForOperation).toBe(false);
    expect(expired.outcome).toBe('EXPIRED');

    // 4. Revoked overrides active status
    const revoked = verifyLicenseEnvelope(envelope, { currentSecret: secretV1 }, {
      now: new Date('2026-12-05T12:00:00.000Z'),
      revoked: true,
    });
    expect(revoked.validForOperation).toBe(false);
    expect(revoked.outcome).toBe('REVOKED');

    // 5. Tampered payload rejected immediately
    const tampered = {
      ...envelope,
      payload: { ...envelope.payload, modules: [...envelope.payload.modules, 'PRODUCTION'] },
    };
    const tamperedRes = verifyLicenseEnvelope(tampered, { currentSecret: secretV1 }, {
      now: new Date('2026-12-05T12:00:00.000Z'),
    });
    expect(tamperedRes.validForOperation).toBe(false);
    expect(tamperedRes.outcome).toBe('TAMPERED');

    // 6. Key rotation: old token still validates when secretV1 moves to previousSecret
    const rotated = verifyLicenseEnvelope(
      envelope,
      { currentSecret: secretV2, previousSecret: secretV1 },
      { now: new Date('2026-12-05T12:00:00.000Z') },
    );
    expect(rotated.validForOperation).toBe(true);
    expect(rotated.matchedKeySecret).toBe('previous');
  });

  test('installation provisioning transition map enforces explicit lifecycle', () => {
    expect(ALLOWED_INSTALLATION_TRANSITIONS.PENDING).toContain('VALIDATING');
    expect(ALLOWED_INSTALLATION_TRANSITIONS.PENDING).not.toContain('PROVISIONED');
    expect(ALLOWED_INSTALLATION_TRANSITIONS.DECOMMISSIONED).toEqual([]);
  });

  test('validateEnv rejects missing or reused CONTROL_PLANE_LICENSE_SECRET in production Enterprise Dedicated', () => {
    const baseProd = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://core:core@localhost:5432/core',
      MINIO_ACCESS_KEY: 'minio',
      MINIO_SECRET_KEY: 'miniosecret123456',
      JWT_ACCESS_SECRET: 'prod-jwt-access-secret-with-more-than-32-chars',
      JWT_REFRESH_SECRET: 'prod-jwt-refresh-secret-with-more-than-32-chars',
      CSRF_SECRET: 'prod-csrf-secret-more-than-16',
      CORE_DEPLOYMENT_MODE: 'ENTERPRISE_DEDICATED',
    };

    expect(() => validateEnv(baseProd)).toThrow(/CONTROL_PLANE_LICENSE_SECRET is required/);
    expect(() =>
      validateEnv({
        ...baseProd,
        CONTROL_PLANE_LICENSE_SECRET: baseProd.JWT_ACCESS_SECRET,
      }),
    ).toThrow(/must differ from JWT_ACCESS_SECRET/);
    expect(() =>
      validateEnv({
        ...baseProd,
        CONTROL_PLANE_LICENSE_SECRET: secretV1,
      }),
    ).not.toThrow();
  });
});
