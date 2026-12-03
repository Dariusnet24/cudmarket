import cors from 'cors';
import type { CookieOptions, Request, Response } from 'express';
import helmet from 'helmet';
import { env, isAllowedOrigin, isProduction } from '../config/env';
import { AppError } from '../lib/errors';

export const corsMiddleware = cors({
  origin(origin, callback) {
    if (isAllowedOrigin(origin)) return callback(null, true);
    return callback(new AppError('Origen no permitido por CORS', 403, 'CORS_FORBIDDEN'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Authorization',
    'Content-Type',
    'X-CSRF-Token',
    'X-Requested-With',
    'Idempotency-Key',
    'Range',
    'X-Request-Id',
  ],
  exposedHeaders: ['X-Request-Id', 'Content-Range', 'Accept-Ranges', 'Content-Length'],
  maxAge: 600,
});

/** CORP dinámico: recursos de la API consumibles desde los orígenes permitidos. */
export function corpMiddleware(req: Request, res: Response, next: () => void) {
  const origin = req.headers.origin;
  if (isAllowedOrigin(origin)) {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  } else {
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  }
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  next();
}

export function originCheck(req: Request, _res: Response, next: (err?: unknown) => void) {
  const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  if (unsafe && req.headers.origin && !isAllowedOrigin(req.headers.origin)) {
    return next(new AppError('Origen no permitido', 403, 'INVALID_ORIGIN'));
  }
  next();
}

export function securityHeaders(req: Request, res: Response, next: () => void) {
  res.setHeader('X-Request-Id', String(req.id ?? ''));
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(self), payment=()');
  next();
}

const connectSrc = [
  "'self'",
  ...new Set([
    env.PUBLIC_WEB_URL,
    env.APP_URL,
    env.API_URL,
    ...env.ALLOWED_ORIGINS.split(',').filter(Boolean).map((o) => o.trim()),
    'https://*.up.railway.app',
    'https://cudmarket.com',
    'https://*.cudmarket.com',
  ]),
];

export const helmetMiddleware = helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
      fontSrc: ["'self'", 'data:'],
      mediaSrc: ["'self'", 'blob:', 'https:'],
      connectSrc,
      objectSrc: ["'none'"],
      frameSrc: ["'none'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"],
      upgradeInsecureRequests: isProduction ? [] : null,
    },
  },
  crossOriginResourcePolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: { policy: 'same-origin' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  hsts: isProduction
    ? { maxAge: 31536000, includeSubDomains: true, preload: true }
    : false,
  noSniff: true,
  frameguard: { action: 'deny' },
  xssFilter: true,
});

export function cookieOptions(httpOnly = true): CookieOptions {
  const secure = isProduction || env.COOKIE_SECURE;
  return {
    httpOnly,
    secure,
    sameSite: secure ? 'none' : 'lax',
    domain: env.COOKIE_DOMAIN || undefined,
    path: '/',
  };
}

export const REFRESH_COOKIE = 'cud_refresh';
export const CSRF_COOKIE = 'cud_csrf';
export const SESSION_HINT_COOKIE = 'cud_session';

export function setRefreshCookie(res: Response, token: string, maxAgeMs: number) {
  res.cookie(REFRESH_COOKIE, token, { ...cookieOptions(true), maxAge: maxAgeMs });
  // Marcador legible por JS para evitar intentos de refresh innecesarios.
  res.cookie(SESSION_HINT_COOKIE, '1', { ...cookieOptions(false), maxAge: maxAgeMs });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(REFRESH_COOKIE, cookieOptions(true));
  res.clearCookie(CSRF_COOKIE, cookieOptions(false));
  res.clearCookie(SESSION_HINT_COOKIE, cookieOptions(false));
}

export function setCsrfCookie(res: Response, token: string) {
  res.cookie(CSRF_COOKIE, token, {
    ...cookieOptions(false),
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}
