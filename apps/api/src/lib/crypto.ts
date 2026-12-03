import { createHmac, createCipheriv, createDecipheriv, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { env } from '../config/env';

function keyBuffer(raw: string, name: string): Buffer {
  let buf: Buffer;
  try {
    buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  } catch {
    throw new Error(`${name} debe ser una clave base64 o hex de 32 bytes`);
  }
  if (buf.length !== 32) {
    // Permite secretos largos derivando una clave de 32 bytes; útil en Railway.
    buf = createHash('sha256').update(raw).digest();
  }
  return buf;
}

const piiKey = keyBuffer(env.PII_ENCRYPTION_KEY, 'PII_ENCRYPTION_KEY');
const qrKey = keyBuffer(env.QR_ENCRYPTION_KEY, 'QR_ENCRYPTION_KEY');
const qrHmacKey = Buffer.from(env.QR_HMAC_SECRET, 'utf8');

/**
 * AES-256-GCM para PII en reposo. Formato: v1.<iv>.<tag>.<ciphertext>
 * Cada valor usa un IV aleatorio de 12 bytes.
 */
export function encryptPII(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', piiKey, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), encrypted.toString('base64url')].join('.');
}

export function decryptPII(payload: string): string {
  if (!payload.startsWith('v1.')) throw new Error('Formato de dato cifrado inválido');
  const [, ivB64, tagB64, dataB64] = payload.split('.');
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('Dato cifrado incompleto');
  const decipher = createDecipheriv('aes-256-gcm', piiKey, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function maskLast4(value: string): string {
  return value.replace(/\s+/g, '').slice(-4);
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function hmac(value: string): string {
  return createHmac('sha256', qrHmacKey).update(value).digest('base64url');
}

function safeEqualB64(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

export interface QrPayload {
  jti: string;
  purpose: 'SELLER_DROP_OFF' | 'BUYER_PICKUP';
  orderId: string;
  orderNumber: string;
  issuedTo: string;
  iat: number;
  exp: number;
  data: Record<string, unknown>;
}

/**
 * Token QR: header.ciphertext.firma
 * - AES-256-GCM cifra el payload completo (incluye datos de envío y teléfonos).
 * - HMAC-SHA256 autentica header+ciphertext (defensa en profundidad).
 * - El payload incluye jti y expiración; el servidor además valida el jti en BD.
 */
export function createQrToken(payload: QrPayload): string {
  const header = Buffer.from(JSON.stringify({ v: 2, alg: 'A256GCM+HS256+DEFLATE' })).toString('base64url');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', qrKey, iv);
  const compressed = deflateRawSync(Buffer.from(JSON.stringify(payload), 'utf8'), { level: 9 });
  const body = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const tag = cipher.getAuthTag();
  const ciphertext = Buffer.concat([iv, tag, body]).toString('base64url');
  const signature = hmac(`${header}.${ciphertext}`);
  return `${header}.${ciphertext}.${signature}`;
}

export function verifyQrToken(token: string): QrPayload {
  const parts = token.trim().split('.');
  if (parts.length !== 3) throw new Error('QR inválido');
  const [header, ciphertext, signature] = parts;
  if (!header || !ciphertext || !signature) throw new Error('QR inválido');
  if (!safeEqualB64(hmac(`${header}.${ciphertext}`), signature)) throw new Error('Firma del QR inválida');
  const raw = Buffer.from(ciphertext, 'base64url');
  if (raw.length < 29) throw new Error('QR inválido');
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const data = raw.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', qrKey, iv);
  decipher.setAuthTag(tag);
  const inflated = inflateRawSync(
    Buffer.concat([decipher.update(data), decipher.final()]),
  );
  const payload = JSON.parse(inflated.toString('utf8')) as QrPayload;
  if (!payload || payload.exp * 1000 < Date.now()) throw new Error('QR expirado');
  return payload;
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}
