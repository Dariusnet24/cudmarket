import type { Role, User } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { unauthorized } from './errors';

export interface AccessPayload {
  sub: string;
  role: Role;
  typ: 'access';
}

export interface RefreshPayload {
  sub: string;
  sid: string;
  fam: string;
  typ: 'refresh';
}

export interface EmailPayload {
  sub: string;
  email: string;
  purpose: 'verify_email' | 'reset_password';
  typ: 'email';
}

export function signAccessToken(user: Pick<User, 'id' | 'role'>): string {
  const payload: AccessPayload = { sub: user.id, role: user.role, typ: 'access' };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.ACCESS_TOKEN_TTL as jwt.SignOptions['expiresIn'],
    issuer: 'cudmarket',
    audience: 'cudmarket-web',
  });
}

export function verifyAccessToken(token: string): AccessPayload {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      issuer: 'cudmarket',
      audience: 'cudmarket-web',
    }) as AccessPayload;
    if (payload.typ !== 'access' || !payload.sub) throw new Error('token inválido');
    return payload;
  } catch {
    throw unauthorized('Sesión expirada o inválida');
  }
}

export function signRefreshToken(userId: string, sessionId: string, familyId: string): string {
  const payload: RefreshPayload = { sub: userId, sid: sessionId, fam: familyId, typ: 'refresh' };
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: `${env.REFRESH_TOKEN_TTL_DAYS}d`,
    issuer: 'cudmarket',
    audience: 'cudmarket-refresh',
  });
}

export function verifyRefreshToken(token: string): RefreshPayload {
  try {
    const payload = jwt.verify(token, env.JWT_REFRESH_SECRET, {
      issuer: 'cudmarket',
      audience: 'cudmarket-refresh',
    }) as RefreshPayload;
    if (payload.typ !== 'refresh' || !payload.sub || !payload.sid) {
      throw new Error('refresh inválido');
    }
    return payload;
  } catch {
    throw unauthorized('Sesión expirada. Inicie sesión nuevamente.');
  }
}

export function signEmailToken(payload: EmailPayload): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: payload.purpose === 'reset_password' ? '30m' : '24h',
    issuer: 'cudmarket',
    audience: 'cudmarket-email',
  });
}

export function verifyEmailToken(token: string): EmailPayload {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      issuer: 'cudmarket',
      audience: 'cudmarket-email',
    }) as EmailPayload;
    if (payload.typ !== 'email') throw new Error('token inválido');
    return payload;
  } catch {
    throw unauthorized('Enlace inválido o expirado');
  }
}
