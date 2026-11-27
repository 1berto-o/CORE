import {
  generateSecureToken,
  hashPassword,
  hashToken,
  parseDurationToMs,
  sanitizeAuditChanges,
  verifyPassword,
} from './security.util';

describe('security.util', () => {
  it('hashes and verifies passwords with argon2id', async () => {
    const hash = await hashPassword('CoreAdmin!2024', 16384, 2);
    expect(hash).toContain('argon2');
    expect(await verifyPassword(hash, 'CoreAdmin!2024')).toBe(true);
    expect(await verifyPassword(hash, 'wrong')).toBe(false);
  });

  it('hashes tokens deterministically', () => {
    expect(hashToken('abc')).toEqual(hashToken('abc'));
    expect(hashToken('abc')).not.toEqual(hashToken('abcd'));
  });

  it('redacts sensitive audit fields', () => {
    const result = sanitizeAuditChanges({
      email: 'a@b.com',
      password: 'secret',
      nested: { refreshToken: 'x', name: 'ok' },
    });
    expect(result.email).toBe('a@b.com');
    expect(result.password).toBe('[REDACTED]');
    expect((result.nested as Record<string, unknown>).refreshToken).toBe('[REDACTED]');
    expect((result.nested as Record<string, unknown>).name).toBe('ok');
  });

  it('parses duration strings', () => {
    expect(parseDurationToMs('15m')).toBe(15 * 60_000);
    expect(parseDurationToMs('7d')).toBe(7 * 86_400_000);
  });

  it('generates secure tokens', () => {
    expect(generateSecureToken(16).length).toBeGreaterThan(10);
  });
});
