import argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import type { User } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import { sha256, randomToken } from '../lib/crypto';
import { AppError, conflict, forbidden, unauthorized } from '../lib/errors';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../lib/jwt';

const ARGON_OPTIONS: argon2.HashOptions = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

let dummyHashPromise: Promise<string> | null = null;
function dummyHash(): Promise<string> {
  if (!dummyHashPromise) dummyHashPromise = argon2.hash(randomToken(24), ARGON_OPTIONS);
  return dummyHashPromise;
}

export function publicUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    role: user.role,
    status: user.status,
    avatarUrl: user.avatarUrl,
    emailVerifiedAt: user.emailVerifiedAt,
    kycStatus: user.kycStatus,
    isLegalEntity: user.isLegalEntity,
    companyName: user.companyName,
    createdAt: user.createdAt,
  };
}

interface AuthMeta {
  ip?: string;
  userAgent?: string;
}

async function createSession(user: User, meta: AuthMeta) {
  const sessionId = randomUUID();
  const familyId = randomUUID();
  const refreshToken = signRefreshToken(user.id, sessionId, familyId);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400_000);
  await prisma.refreshSession.create({
    data: {
      id: sessionId,
      userId: user.id,
      tokenHash: sha256(refreshToken),
      familyId,
      expiresAt,
      ip: meta.ip?.slice(0, 64),
      userAgent: meta.userAgent?.slice(0, 400),
    },
  });
  return {
    refreshToken,
    csrfToken: randomToken(24),
    accessToken: signAccessToken(user),
    user: publicUser(user),
    expiresAt,
  };
}

export async function register(
  input: {
    email: string;
    password: string;
    fullName: string;
    phone?: string;
  },
  meta: AuthMeta,
) {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw conflict('Ya existe una cuenta con este correo');
  const passwordHash = await argon2.hash(input.password, ARGON_OPTIONS);
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash,
      fullName: input.fullName.trim(),
      phone: input.phone?.trim() || null,
      role: 'BUYER',
      status: 'ACTIVE',
      wallet: { create: {} },
      notifications: {
        create: {
          type: 'WELCOME',
          title: 'Bienvenido a CUDMarket',
          body: 'Completa tu KYC para comprar con protección de custodia y comenzar a operar.',
        },
      },
    },
  });
  return { ...(await createSession(user, meta)), session: undefined };
}

export async function login(
  input: { email: string; password: string },
  meta: AuthMeta,
) {
  const email = input.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    await argon2.verify(await dummyHash(), input.password).catch(() => undefined);
    throw unauthorized('Correo o contraseña incorrectos');
  }
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    throw new AppError(
      'Cuenta bloqueada temporalmente por intentos fallidos. Intenta en 15 minutos.',
      423,
      'ACCOUNT_LOCKED',
    );
  }
  const valid = await argon2.verify(user.passwordHash, input.password).catch(() => false);
  if (!valid) {
    const count = user.failedLoginCount + 1;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: count,
        lockedUntil: count >= 5 ? new Date(Date.now() + 15 * 60_000) : null,
      },
    });
    throw unauthorized('Correo o contraseña incorrectos');
  }
  if (user.status === 'BANNED' || user.status === 'SUSPENDED') {
    throw forbidden('La cuenta está suspendida. Contacta a soporte.');
  }
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  return createSession(updated, meta);
}

export async function refreshSession(refreshToken: string | undefined, meta: AuthMeta) {
  if (!refreshToken) throw unauthorized('No hay sesión activa');
  const payload = verifyRefreshToken(refreshToken);
  const tokenHash = sha256(refreshToken);
  const session = await prisma.refreshSession.findUnique({
    where: { id: payload.sid },
    include: { user: true },
  });
  if (!session) {
    throw unauthorized('Sesión no reconocida. Inicia sesión de nuevo.');
  }
  if (session.revokedAt || session.tokenHash !== tokenHash) {
    // Reutilización de refresh token: se revoca toda la familia.
    await prisma.refreshSession.updateMany({
      where: { familyId: session.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw unauthorized('Sesión revocada por seguridad. Inicia sesión de nuevo.');
  }
  if (session.expiresAt.getTime() < Date.now()) {
    await prisma.refreshSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    throw unauthorized('Sesión expirada');
  }
  if (session.user.status !== 'ACTIVE') throw forbidden('Cuenta suspendida');

  const newSessionId = randomUUID();
  const newRefresh = signRefreshToken(session.userId, newSessionId, session.familyId);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400_000);
  await prisma.$transaction([
    prisma.refreshSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date(), replacedByToken: sha256(newRefresh) },
    }),
    prisma.refreshSession.create({
      data: {
        id: newSessionId,
        userId: session.userId,
        tokenHash: sha256(newRefresh),
        familyId: session.familyId,
        expiresAt,
        ip: meta.ip?.slice(0, 64),
        userAgent: meta.userAgent?.slice(0, 400),
      },
    }),
  ]);

  return {
    refreshToken: newRefresh,
    accessToken: signAccessToken(session.user),
    csrfToken: randomToken(24),
    user: publicUser(session.user),
    expiresAt,
  };
}

export async function logout(refreshToken: string | undefined) {
  if (!refreshToken) return;
  try {
    const payload = verifyRefreshToken(refreshToken);
    await prisma.refreshSession.updateMany({
      where: { id: payload.sid, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  } catch {
    // logout es idempotente
  }
}

export async function revokeAllSessions(userId: string) {
  await prisma.refreshSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function me(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      wallet: true,
      sellerProfile: { include: { level: true } },
      partnerProfile: { include: { branches: true } },
      adminPermissions: { select: { permission: true } },
    },
  });
  if (!user) throw unauthorized('Usuario no encontrado');
  return {
    ...publicUser(user),
    wallet: user.wallet,
    sellerProfile: user.sellerProfile,
    partnerProfile: user.partnerProfile,
    permissions: user.role === 'MASTER' ? ['*'] : user.adminPermissions.map((p) => p.permission),
  };
}

export async function changePassword(userId: string, current: string, next: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw unauthorized();
  const valid = await argon2.verify(user.passwordHash, current).catch(() => false);
  if (!valid) throw forbidden('La contraseña actual no es correcta');
  const passwordHash = await argon2.hash(next, ARGON_OPTIONS);
  await prisma.user.update({ where: { id: userId }, data: { passwordHash } });
  await revokeAllSessions(userId);
}
