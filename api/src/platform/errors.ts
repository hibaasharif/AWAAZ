// One error type and one error handler, so every failure becomes the same JSON shape:
// { error: { code, message, details? }, requestId }
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import mongoose from 'mongoose';
import { logger } from './logger';
import { getContext } from './context';

export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

export const Errors = {
  badRequest: (msg = 'Invalid request', details?: unknown) => new AppError(400, 'BAD_REQUEST', msg, details),
  unauthorized: (msg = 'Authentication required') => new AppError(401, 'UNAUTHORIZED', msg),
  forbidden: (msg = 'Not allowed') => new AppError(403, 'FORBIDDEN', msg),
  notFound: (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found`),
  conflict: (msg: string) => new AppError(409, 'CONFLICT', msg),
  tooMany: (msg = 'Too many requests, try again later') => new AppError(429, 'RATE_LIMITED', msg),
  unavailable: (code: string, msg: string) => new AppError(503, code, msg),
};

/** Thrown by the tenant plugin when a query runs without tenant context (fail closed). */
export class TenantContextMissingError extends AppError {
  constructor(model: string) {
    super(500, 'TENANT_CONTEXT_MISSING', `Query on ${model} refused: no tenant context`);
  }
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(Errors.notFound('Route'));

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const requestId = getContext()?.requestId;
  let e: AppError;
  if (err instanceof AppError) e = err;
  else if (err instanceof ZodError) e = Errors.badRequest('Validation failed', err.flatten());
  else if (err instanceof mongoose.Error.ValidationError) e = Errors.badRequest('Validation failed', Object.keys(err.errors));
  else if (err instanceof mongoose.Error.CastError) e = Errors.badRequest(`Invalid ${err.path}`);
  else if ((err as { code?: number }).code === 11000) e = Errors.conflict('A record with the same unique value already exists');
  else if ((err as { type?: string }).type === 'entity.too.large') e = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large');
  else if ((err as { type?: string }).type === 'entity.parse.failed') e = Errors.badRequest('Malformed JSON');
  else e = new AppError(500, 'INTERNAL', 'Something went wrong');

  if (e.status >= 500) logger.error({ err }, 'request failed');
  else logger.warn({ code: e.code, status: e.status }, e.message);

  res.status(e.status).json({ error: { code: e.code, message: e.message, details: e.details }, requestId });
};
