import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** Parse a base64 32-byte key (SEED_ENCRYPTION_KEY). */
export function parseSeedKey(base64: string | undefined): Buffer {
  if (!base64) throw new Error('SEED_ENCRYPTION_KEY is not set');
  const key = Buffer.from(base64, 'base64');
  if (key.length !== 32) throw new Error('SEED_ENCRYPTION_KEY must be 32 bytes (base64)');
  return key;
}

/** AES-256-GCM. Output: base64url(iv).base64url(ciphertext).base64url(tag) */
export function encryptSecret(plaintext: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [iv, ct, cipher.getAuthTag()].map((b) => b.toString('base64url')).join('.');
}

export function decryptSecret(payload: string, key: Buffer): string {
  const [iv, ct, tag] = payload.split('.').map((p) => Buffer.from(p, 'base64url'));
  if (!iv || !ct || !tag) throw new Error('malformed encrypted secret');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}
