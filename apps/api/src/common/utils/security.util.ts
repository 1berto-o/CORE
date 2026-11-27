import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'crypto';

export async function hashPassword(
  password: string,
  memoryCost = 65536,
  timeCost = 3,
): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost,
    timeCost,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateSecureToken(bytes = 48): string {
  return randomBytes(bytes).toString('base64url');
}

export function sanitizeAuditChanges(input: Record<string, unknown>): Record<string, unknown> {
  const sensitive = [
    'password',
    'passwordHash',
    'refreshToken',
    'refreshTokenHash',
    'accessToken',
    'token',
    'secret',
    'csrf',
  ];
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (sensitive.some((s) => key.toLowerCase().includes(s.toLowerCase()))) {
      result[key] = '[REDACTED]';
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      result[key] = sanitizeAuditChanges(value as Record<string, unknown>);
    } else {
      result[key] = value;
    }
  }
  return result;
}

export function parseDurationToMs(duration: string): number {
  const match = /^(\d+)([smhd])$/.exec(duration.trim());
  if (!match) return 15 * 60 * 1000;
  const value = parseInt(match[1], 10);
  const unit = match[2];
  const map: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
  return value * (map[unit] || 60_000);
}
