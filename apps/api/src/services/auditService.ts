import type { Request } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import type { TxClient } from './walletService';

interface AuditInput {
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  req?: Request;
}

function jsonSafe(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  try {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  } catch {
    return undefined;
  }
}

export async function writeAudit(input: AuditInput, tx?: TxClient) {
  const client = tx ?? prisma;
  const data: Prisma.AuditLogUncheckedCreateInput = {
    actorId: input.actorId ?? undefined,
    actorRole: input.actorRole ?? undefined,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? undefined,
    before: jsonSafe(input.before),
    after: jsonSafe(input.after),
    ip: input.req?.ip,
    userAgent: input.req?.get('user-agent')?.slice(0, 400),
    requestId: input.req?.id ? String(input.req.id) : undefined,
  };
  return client.auditLog.create({ data });
}
