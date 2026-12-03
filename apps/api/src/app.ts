import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { env } from './config/env';
import { logger } from './lib/logger';
import { errorHandler, notFound } from './lib/errors';
import {
  corsMiddleware,
  corpMiddleware,
  helmetMiddleware,
  originCheck,
  securityHeaders,
} from './middleware/security';
import { globalLimiter } from './middleware/rateLimit';
import authRoutes from './routes/auth';
import userRoutes from './routes/users';
import uploadRoutes from './routes/uploads';
import catalogRoutes from './routes/catalog';
import sellerProductRoutes from './routes/sellerProducts';
import orderRoutes from './routes/orders';
import walletRoutes from './routes/wallet';
import partnerRoutes from './routes/partner';
import adminRoutes from './routes/admin';
import adminConfigRoutes from './routes/adminConfig';
import appealRoutes from './routes/appeals';
import forumRoutes from './routes/forum';
import publicRoutes from './routes/public';
import rateRoutes from './routes/rates';
import { prisma } from './lib/prisma';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);
  app.set('query parser', 'simple');

  app.use(
    pinoHttp({
      logger,
      genReqId: (req: Request, res: Response) => {
        const existing = req.headers['x-request-id'];
        const id = typeof existing === 'string' && existing.length < 80 ? existing : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/api/v1/health' },
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
    }),
  );
  app.use((req: Request, _res: Response, next: NextFunction) => {
    req.id = String((req as Request & { id?: string }).id ?? randomUUID());
    next();
  });

  app.use(helmetMiddleware);
  app.use(corpMiddleware);
  app.use(corsMiddleware);
  app.use(originCheck);
  app.use(securityHeaders);
  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb', strict: true }));
  app.use(express.urlencoded({ extended: false, limit: '256kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'cudmarket-api', timestamp: new Date().toISOString() });
  });

  app.get('/health/ready', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ready', db: 'up', timestamp: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'not_ready', db: 'down' });
    }
  });

  app.use('/api', globalLimiter);
  app.use('/api/v1/public', publicRoutes);
  app.use('/api/v1/rates', rateRoutes);
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/users', userRoutes);
  app.use('/api/v1/files', uploadRoutes);
  app.use('/api/v1/catalog', catalogRoutes);
  app.use('/api/v1/seller/products', sellerProductRoutes);
  app.use('/api/v1/orders', orderRoutes);
  app.use('/api/v1/wallet', walletRoutes);
  app.use('/api/v1/partner', partnerRoutes);
  app.use('/api/v1/admin/config', adminConfigRoutes);
  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1/appeals', appealRoutes);
  app.use('/api/v1/forum', forumRoutes);

  app.use('/api', (_req: Request, _res: Response, next: NextFunction) =>
    next(notFound('Endpoint de API no encontrado')),
  );

  const publicDir = path.resolve(__dirname, '..', 'public');
  if (fs.existsSync(publicDir)) {
    app.use(
      express.static(publicDir, {
        index: false,
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || !req.accepts('html')) return next();
      res.sendFile(path.join(publicDir, 'index.html'), {
        headers: { 'Cache-Control': 'no-cache' },
      });
    });
  }

  app.use(errorHandler);

  return app;
}
