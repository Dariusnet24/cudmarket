import { describe, expect, it } from 'vitest';
import { createQrToken, verifyQrToken, encryptPII, decryptPII } from '../src/lib/crypto';

const payload = {
  jti: '8a1c5f54-12f5-4d95-a7c1-6a8a9f0a1b2c',
  purpose: 'SELLER_DROP_OFF' as const,
  orderId: '8a1c5f54-12f5-4d95-a7c1-6a8a9f0a1b2d',
  orderNumber: 'CUD-261203-ABC123',
  issuedTo: '8a1c5f54-12f5-4d95-a7c1-6a8a9f0a1b2e',
  iat: Math.floor(Date.now() / 1000),
  exp: Math.floor(Date.now() / 1000) + 3600,
  data: {
    buyer: { fullName: 'María Pérez', phone: '+58 412 000 0000' },
    pickupBranch: { name: 'Sucursal Chacao', city: 'Caracas' },
  },
};

describe('QR cifrado', () => {
  it('cifra, firma y recupera el payload', () => {
    const token = createQrToken(payload);
    expect(token.split('.')).toHaveLength(3);
    expect(token).not.toContain('María');
    const decoded = verifyQrToken(token);
    expect(decoded.orderNumber).toBe(payload.orderNumber);
    expect(decoded.data).toEqual(payload.data);
  });

  it('detecta manipulación del ciphertext', () => {
    const token = createQrToken(payload);
    const [header, ciphertext, signature] = token.split('.');
    const tampered = `${header}.${ciphertext.slice(0, -2)}AA.${signature}`;
    expect(() => verifyQrToken(tampered)).toThrow();
  });

  it('detecta firma inválida', () => {
    const token = createQrToken(payload);
    const [header, ciphertext] = token.split('.');
    expect(() => verifyQrToken(`${header}.${ciphertext}.aaaa`)).toThrow();
  });

  it('rechaza token expirado', () => {
    const expired = { ...payload, exp: Math.floor(Date.now() / 1000) - 10 };
    const token = createQrToken(expired);
    expect(() => verifyQrToken(token)).toThrow(/expirado/i);
  });

  it('no acepta payloads con estructura incorrecta', () => {
    expect(() => verifyQrToken('abc')).toThrow();
  });
});

describe('PII encryption', () => {
  it('cifra y descifra datos sensibles con IV aleatorio', () => {
    const a = encryptPII('V-12345678');
    const b = encryptPII('V-12345678');
    expect(a).not.toBe(b);
    expect(decryptPII(a)).toBe('V-12345678');
    expect(decryptPII(b)).toBe('V-12345678');
  });

  it('rechaza ciphertext alterado', () => {
    const encrypted = encryptPII('J-12345678-9');
    expect(() => decryptPII(`${encrypted.slice(0, -2)}AA`)).toThrow();
  });
});
