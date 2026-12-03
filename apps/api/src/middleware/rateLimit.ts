import type { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import type { Store, Options, IncrementResponse } from 'express-rate-limit';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';

/**
 * Store distribuido sobre PostgreSQL. Evita que el rate limiting se evada al
 * escalar múltiples réplicas en Railway.
 */
export class PrismaLimitStore implements Store {
  prefix: string;
  windowMs = 60_000;
  private cleanupCounter = 0;

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  async increment(key: string): Promise<IncrementResponse> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.windowMs);
    const composite = `${this.prefix}:${key}`;
    try {
      const rows = await prisma.$queryRaw<Array<{ points: number; expiresAt: Date }>>`
        INSERT INTO "RateLimitBucket" ("key", "points", "expiresAt", "updatedAt")
        VALUES (${composite}, 1, ${expiresAt}, ${now})
        ON CONFLICT ("key") DO UPDATE SET
          "points" = CASE WHEN "RateLimitBucket"."expiresAt" <= ${now} THEN 1 ELSE "RateLimitBucket"."points" + 1 END,
          "expiresAt" = CASE WHEN "RateLimitBucket"."expiresAt" <= ${now} THEN ${expiresAt} ELSE "RateLimitBucket"."expiresAt" END,
          "updatedAt" = ${now}
        RETURNING "points", "expiresAt"
      `;
      this.cleanupCounter += 1;
      if (this.cleanupCounter % 500 === 0) {
        void prisma.rateLimitBucket
          .deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 3600_000) } } })
          .catch((err) => logger.warn({ err }, 'No se pudo limpiar rate limit buckets'));
      }
      const row = rows[0];
      return { totalHits: row?.points ?? 1, resetTime: row?.expiresAt ?? expiresAt };
    } catch (error) {
      logger.error({ error }, 'Rate limit store error; se permite la petición');
      return { totalHits: 1, resetTime: expiresAt };
    }
  }

  async decrement(key: string): Promise<void> {
    await prisma.rateLimitBucket
      .update({
        where: { key: `${this.prefix}:${key}` },
        data: { points: { decrement: 1 } },
      })
      .catch(() => undefined);
  }

  async resetKey(key: string): Promise<void> {
    await prisma.rateLimitBucket
      .delete({ where: { key: `${this.prefix}:${key}` } })
      .catch(() => undefined);
  }
}

function keyGenerator(req: Request): string {
  if (req.user?.id) return `u:${req.user.id}`;
  return `ip:${req.ip ?? req.socket.remoteAddress ?? 'unknown'}`;
}

function handler(_req: Request, res: Response) {
  res.status(429).json({
    error: {
      code: 'RATE_LIMITED',
      message: 'Demasiadas solicitudes. Espera unos minutos e intenta de nuevo.',
    },
  });
}

export function makeLimiter(
  prefix: string,
  windowMs: number,
  max: number,
  skipSuccessfulRequests = false,
) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator,
    handler,
    skipSuccessfulRequests,
    store: new PrismaLimitStore(prefix),
  });
}

export const globalLimiter = makeLimiter('global', 5 * 60_000, 600);
export const authLimiter = makeLimiter('auth', 15 * 60_000, 20);
export const refreshLimiter = makeLimiter('refresh', 15 * 60_000, 120);
export const registerLimiter = makeLimiter('register', 60 * 60_000, 6);
export const sensitiveLimiter = makeLimiter('sensitive', 60_000, 30);
export const financialLimiter = makeLimiter('financial', 10 * 60_000, 20);
export const uploadLimiter = makeLimiter('upload', 10 * 60_000, 40);
export const scannerLimiter = makeLimiter('scanner', 5 * 60_000, 120);
export const aiLimiter = makeLimiter('ai', 10 * 60_000, 25);
export const catalogLimiter = makeLimiter('catalog', 10 * 60_000, 300);
