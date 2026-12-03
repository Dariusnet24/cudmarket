import { PrismaClient } from '@prisma/client';
import { env, isProduction } from '../config/env';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: isProduction ? ['error', 'warn'] : ['error', 'warn'],
    datasources: { db: { url: env.DATABASE_URL } },
  });

if (!isProduction) globalForPrisma.prisma = prisma;

export type Tx = Parameters<PrismaClient['$transaction']>[0] extends (
  tx: infer T,
) => unknown
  ? T
  : never;
