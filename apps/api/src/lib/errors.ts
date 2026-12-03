import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodSchema } from 'zod';
import { Prisma } from '@prisma/client';
import multer from 'multer';
import { logger } from './logger';

export class AppError extends Error {
  statusCode: number;
  code: string;
  details?: unknown;

  constructor(message: string, statusCode = 400, code = 'BAD_REQUEST', details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError(message, 400, 'BAD_REQUEST', details);
export const unauthorized = (message = 'No autenticado') =>
  new AppError(message, 401, 'UNAUTHORIZED');
export const forbidden = (message = 'No autorizado') => new AppError(message, 403, 'FORBIDDEN');
export const notFound = (message = 'Recurso no encontrado') =>
  new AppError(message, 404, 'NOT_FOUND');
export const conflict = (message: string, details?: unknown) =>
  new AppError(message, 409, 'CONFLICT', details);
export const unprocessable = (message: string, details?: unknown) =>
  new AppError(message, 422, 'UNPROCESSABLE_ENTITY', details);
export const tooMany = (message = 'Demasiadas solicitudes') =>
  new AppError(message, 429, 'RATE_LIMITED');

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) return next(zodError(result.error));
    req.body = result.data;
    next();
  };
}

export function validateQuery<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.query);
    if (!result.success) return next(zodError(result.error));
    (req as Request & { validatedQuery: T }).validatedQuery = result.data;
    next();
  };
}

export function zodError(error: ZodError): AppError {
  return new AppError(
    'Datos inválidos',
    422,
    'VALIDATION_ERROR',
    error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    })),
  );
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  let status = 500;
  let code = 'INTERNAL_SERVER_ERROR';
  let message = 'Error interno del servidor';
  let details: unknown;

  if (err instanceof AppError) {
    status = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (err instanceof ZodError) {
    const appErr = zodError(err);
    status = appErr.statusCode;
    code = appErr.code;
    message = appErr.message;
    details = appErr.details;
  } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      status = 409;
      code = 'DUPLICATE';
      message = 'Ya existe un registro con esos datos';
    } else if (err.code === 'P2025') {
      status = 404;
      code = 'NOT_FOUND';
      message = 'Recurso no encontrado';
    } else if (err.code === 'P2034') {
      status = 409;
      code = 'CONFLICT_RETRY';
      message = 'Conflicto de concurrencia, intente de nuevo';
    }
  } else if (err instanceof Prisma.PrismaClientValidationError) {
    status = 400;
    code = 'INVALID_DATA';
    message = 'Datos inválidos para la operación';
  } else if (err instanceof multer.MulterError) {
    status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    code = err.code === 'LIMIT_FILE_SIZE' ? 'FILE_TOO_LARGE' : 'UPLOAD_ERROR';
    message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'El archivo supera el tamaño máximo permitido'
        : 'No se pudo procesar el archivo';
  } else if (
    typeof err === 'object' &&
    err !== null &&
    (err as { type?: string }).type === 'entity.too.large'
  ) {
    status = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'La solicitud es demasiado grande';
  } else if (
    typeof err === 'object' &&
    err !== null &&
    (err as { type?: string }).type === 'entity.parse.failed'
  ) {
    status = 400;
    code = 'INVALID_JSON';
    message = 'JSON inválido';
  }

  const requestId = (req as Request & { id?: string }).id;
  if (status >= 500) {
    logger.error({ err, requestId, path: req.path }, 'Unhandled error');
  } else {
    logger.warn({ code, requestId, path: req.path, msg: message }, 'Request error');
  }

  res.status(status).json({
    error: {
      code,
      message,
      details: details ?? undefined,
      requestId,
    },
  });
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction) {
  next(notFound(`Ruta no encontrada: ${req.method} ${req.path}`));
}

export function parsePagination(query: Record<string, unknown>) {
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 20));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}
