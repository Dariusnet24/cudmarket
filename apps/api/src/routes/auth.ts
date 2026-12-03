import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, validateBody } from '../lib/errors';
import { authenticate } from '../middleware/auth';
import { authLimiter, refreshLimiter, registerLimiter, sensitiveLimiter } from '../middleware/rateLimit';
import {
  CSRF_COOKIE,
  REFRESH_COOKIE,
  clearAuthCookies,
  setCsrfCookie,
  setRefreshCookie,
} from '../middleware/security';
import { csrfProtection } from '../middleware/csrf';
import {
  changePassword,
  login,
  logout,
  me,
  refreshSession,
  register,
  revokeAllSessions,
} from '../services/authService';
import { randomToken } from '../lib/crypto';
import { env } from '../config/env';

const router = Router();

export const passwordSchema = z
  .string()
  .min(12, 'La contraseña debe tener al menos 12 caracteres')
  .max(128, 'La contraseña es demasiado larga')
  .regex(/[a-z]/, 'Debe incluir al menos una minúscula')
  .regex(/[A-Z]/, 'Debe incluir al menos una mayúscula')
  .regex(/[0-9]/, 'Debe incluir al menos un número')
  .regex(/[^A-Za-z0-9]/, 'Debe incluir al menos un símbolo');

const registerSchema = z.object({
  email: z.string().email('Correo inválido').max(254),
  password: passwordSchema,
  fullName: z.string().trim().min(3, 'Nombre demasiado corto').max(160),
  phone: z
    .string()
    .trim()
    .min(7)
    .max(32)
    .regex(/^[+0-9()\s-]+$/, 'Teléfono inválido')
    .optional(),
  acceptTerms: z.literal(true, {
    errorMap: () => ({ message: 'Debes aceptar los términos y la política de privacidad' }),
  }),
});

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128),
});

function meta(req: import('express').Request) {
  return { ip: req.ip, userAgent: req.get('user-agent') };
}

router.post(
  '/register',
  registerLimiter,
  validateBody(registerSchema),
  asyncHandler(async (req, res) => {
    const result = await register(req.body, meta(req));
    setRefreshCookie(res, result.refreshToken, env.REFRESH_TOKEN_TTL_DAYS * 86400_000);
    setCsrfCookie(res, result.csrfToken);
    res.status(201).json({
      data: {
        accessToken: result.accessToken,
        csrfToken: result.csrfToken,
        user: result.user,
      },
    });
  }),
);

router.post(
  '/login',
  authLimiter,
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const result = await login(req.body, meta(req));
    setRefreshCookie(res, result.refreshToken, env.REFRESH_TOKEN_TTL_DAYS * 86400_000);
    setCsrfCookie(res, result.csrfToken);
    res.json({
      data: {
        accessToken: result.accessToken,
        csrfToken: result.csrfToken,
        user: result.user,
      },
    });
  }),
);

router.post(
  '/refresh',
  refreshLimiter,
  csrfProtection,
  asyncHandler(async (req, res) => {
    const result = await refreshSession(req.cookies?.[REFRESH_COOKIE], meta(req));
    setRefreshCookie(res, result.refreshToken, env.REFRESH_TOKEN_TTL_DAYS * 86400_000);
    setCsrfCookie(res, result.csrfToken);
    res.json({
      data: {
        accessToken: result.accessToken,
        csrfToken: result.csrfToken,
        user: result.user,
      },
    });
  }),
);

router.post(
  '/logout',
  csrfProtection,
  asyncHandler(async (req, res) => {
    await logout(req.cookies?.[REFRESH_COOKIE]);
    clearAuthCookies(res);
    res.status(204).end();
  }),
);

router.get(
  '/csrf',
  refreshLimiter,
  asyncHandler(async (_req, res) => {
    const token = randomToken(24);
    setCsrfCookie(res, token);
    res.json({ data: { csrfToken: token } });
  }),
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    res.json({ data: await me(req.user!.id) });
  }),
);

router.post(
  '/change-password',
  authenticate,
  sensitiveLimiter,
  validateBody(
    z.object({
      currentPassword: z.string().min(1).max(128),
      newPassword: passwordSchema,
    }),
  ),
  asyncHandler(async (req, res) => {
    await changePassword(req.user!.id, req.body.currentPassword, req.body.newPassword);
    clearAuthCookies(res);
    res.json({ data: { message: 'Contraseña actualizada. Inicia sesión nuevamente.' } });
  }),
);

router.post(
  '/logout-all',
  authenticate,
  sensitiveLimiter,
  asyncHandler(async (req, res) => {
    await revokeAllSessions(req.user!.id);
    clearAuthCookies(res);
    res.status(204).end();
  }),
);

export default router;
