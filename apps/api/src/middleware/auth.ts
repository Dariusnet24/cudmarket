import type { NextFunction, Request, Response } from 'express';
import type { Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { forbidden, unauthorized } from '../lib/errors';
import { verifyAccessToken } from '../lib/jwt';
import { isAdminRole, type Permission } from '../lib/permissions';

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw unauthorized();
    const token = header.slice(7);
    const payload = verifyAccessToken(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        role: true,
        email: true,
        status: true,
        kycStatus: true,
        adminPermissions: { select: { permission: true } },
      },
    });
    if (!user) throw unauthorized('Usuario no encontrado');
    if (user.status !== 'ACTIVE') {
      throw forbidden('La cuenta está suspendida o pendiente de verificación');
    }
    req.user = {
      id: user.id,
      role: user.role,
      email: user.email,
      status: user.status,
      kycStatus: user.kycStatus,
      permissions:
        user.role === 'MASTER'
          ? ['*']
          : user.adminPermissions.map((p) => p.permission),
    };
    next();
  } catch (error) {
    next(error);
  }
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return next();
  return authenticate(req, _res, next);
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden('Rol no autorizado para esta acción'));
    next();
  };
}

export function requirePermission(...permissions: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!isAdminRole(req.user.role)) return next(forbidden());
    if (req.user.role === 'MASTER') return next();
    const granted = new Set(req.user.permissions);
    if (!permissions.some((p) => granted.has(p))) {
      return next(forbidden('Permiso insuficiente'));
    }
    next();
  };
}

export function requireKyc(roles: Role[] = ['BUYER', 'SELLER']) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden('Rol no autorizado'));
    if (req.user.kycStatus !== 'APPROVED') {
      return next(forbidden('Debes completar y aprobar tu KYC para realizar esta operación'));
    }
    next();
  };
}
