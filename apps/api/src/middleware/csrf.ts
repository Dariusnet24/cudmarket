import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors';
import { CSRF_COOKIE } from './security';

/** Double-submit cookie para endpoints que usan la cookie de refresh. */
export function csrfProtection(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers['x-csrf-token'];
  const cookie = req.cookies?.[CSRF_COOKIE];
  if (
    typeof header !== 'string' ||
    typeof cookie !== 'string' ||
    header.length < 20 ||
    header !== cookie
  ) {
    return next(new AppError('Token CSRF inválido o ausente', 403, 'CSRF_INVALID'));
  }
  next();
}
