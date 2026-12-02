import * as crypto from 'crypto';

const CIPHER_ALGO = 'aes-256-gcm';

export function generateClientId(): string {
  return `core_cli_${crypto.randomBytes(12).toString('hex')}`;
}

export function generateClientSecret(): string {
  return `core_sec_${crypto.randomBytes(24).toString('base64url')}`;
}

export function generateWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString('base64url')}`;
}

export function extractPrefix(secret: string, len = 14): string {
  return secret.slice(0, len);
}

export function hashClientSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret, 'utf8').digest('hex');
}

export function verifyClientSecret(rawSecret: string, expectedHashHex: string): boolean {
  if (!rawSecret || !expectedHashHex) return false;
  const computed = hashClientSecret(rawSecret);
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(expectedHashHex, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function deriveAes256Key(masterSecret: string): Buffer {
  return crypto.createHash('sha256').update(`core:integrations:aes:${masterSecret}`, 'utf8').digest();
}

export function encryptIntegrationSecret(plaintext: string, masterSecret: string): string {
  const key = deriveAes256Key(masterSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(CIPHER_ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

export function decryptIntegrationSecret(ciphertext: string, masterSecret: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted secret envelope version');
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const key = deriveAes256Key(masterSecret);
  const decipher = crypto.createDecipheriv(CIPHER_ALGO, key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const dec = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]);
  return dec.toString('utf8');
}

export function signWebhookPayload(
  secret: string,
  timestampSeconds: string,
  deliveryId: string,
  rawBody: string,
): string {
  const signed = `${timestampSeconds}.${deliveryId}.${rawBody}`;
  const hex = crypto.createHmac('sha256', secret).update(signed, 'utf8').digest('hex');
  return `v1=${hex}`;
}

export function verifyHmacSignature(
  secret: string,
  signedContent: string,
  providedSignature: string,
): boolean {
  if (!secret || !providedSignature) return false;
  const normalized = providedSignature.startsWith('v1=')
    ? providedSignature.slice(3).trim()
    : providedSignature.trim();
  if (!/^[0-9a-f]{64}$/i.test(normalized)) return false;

  const expected = crypto.createHmac('sha256', secret).update(signedContent, 'utf8').digest('hex');
  const a = Buffer.from(expected.toLowerCase(), 'utf8');
  const b = Buffer.from(normalized.toLowerCase(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
