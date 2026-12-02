import { createHash, createHmac, timingSafeEqual } from 'crypto';
import {
  LicenseValidationOutcomeCode,
  SignedLicenseEnvelope,
  SignedLicensePayload,
} from '@core/contracts';

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

export function computePayloadHash(payload: SignedLicensePayload): string {
  return sha256Hex(canonicalJson(payload));
}

export function signLicensePayload(
  payload: SignedLicensePayload,
  keyId: string,
  secret: string,
): SignedLicenseEnvelope {
  if (!secret || secret.trim().length < 16) {
    throw new Error('Control Plane license signing secret is missing or below minimum length');
  }
  const payloadHash = computePayloadHash(payload);
  const signature = createHmac('sha256', secret)
    .update(`${keyId}.${payloadHash}`, 'utf8')
    .digest('hex');

  return {
    keyId,
    algorithm: 'HMAC-SHA256',
    payload,
    payloadHash,
    signature,
  };
}

function safeHexEqual(a: string, b: string): boolean {
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) return false;
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

export interface VerifyLicenseSecrets {
  currentSecret: string;
  previousSecret?: string;
}

export interface LicenseVerificationResult {
  validForOperation: boolean;
  outcome: LicenseValidationOutcomeCode;
  inGracePeriod: boolean;
  graceUntil: string | null;
  reason?: string;
  matchedKeySecret?: 'current' | 'previous';
}

export function verifyLicenseEnvelope(
  envelope: SignedLicenseEnvelope,
  secrets: VerifyLicenseSecrets,
  options?: {
    now?: Date;
    revoked?: boolean;
    expectedOrganizationId?: string;
    expectedInstallationId?: string | null;
  },
): LicenseVerificationResult {
  const now = options?.now ?? new Date();
  if (!envelope || typeof envelope !== 'object' || !envelope.payload) {
    return {
      validForOperation: false,
      outcome: 'TAMPERED',
      inGracePeriod: false,
      graceUntil: null,
      reason: 'Malformed license envelope',
    };
  }

  const { payload, keyId, payloadHash, signature, algorithm } = envelope;
  if (
    algorithm !== 'HMAC-SHA256' ||
    payload.schemaVersion !== 1 ||
    !keyId ||
    !payloadHash ||
    !signature
  ) {
    return {
      validForOperation: false,
      outcome: 'TAMPERED',
      inGracePeriod: false,
      graceUntil: null,
      reason: 'Unsupported or incomplete license signature envelope',
    };
  }

  if (options?.expectedOrganizationId && payload.organizationId !== options.expectedOrganizationId) {
    return {
      validForOperation: false,
      outcome: 'TAMPERED',
      inGracePeriod: false,
      graceUntil: null,
      reason: 'License organizationId mismatch',
    };
  }

  if (
    options?.expectedInstallationId &&
    payload.installationId &&
    payload.installationId !== options.expectedInstallationId
  ) {
    return {
      validForOperation: false,
      outcome: 'TAMPERED',
      inGracePeriod: false,
      graceUntil: null,
      reason: 'License installationId mismatch',
    };
  }

  const recomputedHash = computePayloadHash(payload);
  if (!safeHexEqual(recomputedHash, payloadHash)) {
    return {
      validForOperation: false,
      outcome: 'TAMPERED',
      inGracePeriod: false,
      graceUntil: null,
      reason: 'License payload integrity hash mismatch',
    };
  }

  const candidateSecrets: Array<{ kind: 'current' | 'previous'; secret: string }> = [];
  if (secrets.currentSecret) {
    candidateSecrets.push({ kind: 'current', secret: secrets.currentSecret });
  }
  if (secrets.previousSecret) {
    candidateSecrets.push({ kind: 'previous', secret: secrets.previousSecret });
  }

  let matched: 'current' | 'previous' | undefined;
  for (const candidate of candidateSecrets) {
    const expectedSig = createHmac('sha256', candidate.secret)
      .update(`${keyId}.${payloadHash}`, 'utf8')
      .digest('hex');
    if (safeHexEqual(expectedSig, signature)) {
      matched = candidate.kind;
      break;
    }
  }

  if (!matched) {
    return {
      validForOperation: false,
      outcome: 'TAMPERED',
      inGracePeriod: false,
      graceUntil: null,
      reason: 'Cryptographic signature verification failed',
    };
  }

  if (options?.revoked) {
    return {
      validForOperation: false,
      outcome: 'REVOKED',
      inGracePeriod: false,
      graceUntil: null,
      reason: 'License has been explicitly revoked',
      matchedKeySecret: matched,
    };
  }

  const expiresAtMs = Date.parse(payload.expiresAt);
  if (!Number.isFinite(expiresAtMs)) {
    return {
      validForOperation: false,
      outcome: 'TAMPERED',
      inGracePeriod: false,
      graceUntil: null,
      reason: 'Invalid license expiration timestamp',
    };
  }

  const graceHours = Math.max(0, Number(payload.gracePeriodHours || 0));
  const graceUntilMs = expiresAtMs + graceHours * 3600_000;
  const graceUntil = new Date(graceUntilMs).toISOString();

  if (now.getTime() <= expiresAtMs) {
    return {
      validForOperation: true,
      outcome: 'VALID',
      inGracePeriod: false,
      graceUntil,
      matchedKeySecret: matched,
    };
  }

  if (now.getTime() <= graceUntilMs) {
    return {
      validForOperation: true,
      outcome: 'GRACE_PERIOD',
      inGracePeriod: true,
      graceUntil,
      reason: 'License expired; operating within offline grace period tolerance',
      matchedKeySecret: matched,
    };
  }

  return {
    validForOperation: false,
    outcome: 'EXPIRED',
    inGracePeriod: false,
    graceUntil,
    reason: 'License validity and offline grace period have expired',
    matchedKeySecret: matched,
  };
}
