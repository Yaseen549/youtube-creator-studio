import crypto from 'node:crypto';
import { getServerEnv } from '@/lib/env';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;

/**
 * Derives a 32-byte encryption buffer from TOKEN_ENCRYPTION_KEY (64-char hex or base64).
 * Throws explicitly if missing or invalid length.
 */
function resolveEncryptionKey(rawKey) {
  const value = (rawKey ?? getServerEnv().TOKEN_ENCRYPTION_KEY).trim();
  if (!value) {
    throw new Error('TOKEN_ENCRYPTION_KEY is not configured.');
  }

  if (/^[0-9a-fA-F]{64}$/.test(value)) {
    return Buffer.from(value, 'hex');
  }

  const b64 = Buffer.from(value, 'base64');
  if (b64.length === 32) {
    return b64;
  }

  throw new Error('TOKEN_ENCRYPTION_KEY must be a 32-byte secret (64 hex chars or 32-byte base64).');
}

/**
 * Encrypts a sensitive token string (e.g., OAuth refresh token) with AES-256-GCM.
 * Returns ciphertext, IV, and auth tag separately for storage outside the key.
 */
export function encryptSecret(plaintext, keyOverride) {
  if (typeof plaintext !== 'string' || plaintext.length === 0) {
    throw new Error('Plaintext secret must be a non-empty string.');
  }

  const key = resolveEncryptionKey(keyOverride);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    keyVersion: 1,
  };
}

/**
 * Decrypts an AES-256-GCM encrypted secret payload.
 */
export function decryptSecret({ ciphertext, iv, tag }, keyOverride) {
  if (!ciphertext || !iv || !tag) {
    throw new Error('Encrypted payload is incomplete.');
  }

  const key = resolveEncryptionKey(keyOverride);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ciphertext, 'base64')),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}
