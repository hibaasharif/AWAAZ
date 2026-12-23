import crypto from 'node:crypto';
import type { RequestHandler, Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config';
import { runWithContext } from './context';
import { Errors } from './errors';

/** Starts the AsyncLocalStorage context for the request and assigns/propagates a request id. */
export const requestContext: RequestHandler = (req, res, next) => {
  const incoming = req.headers['x-request-id'];
  const requestId = typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader('X-Request-Id', requestId);
  runWithContext({ requestId }, () => next());
};

// The API only serves JSON, so the CSP can be the strictest possible.
export const securityHeaders = helmet({
  contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] } },
  crossOriginResourcePolicy: { policy: 'same-site' },
  referrerPolicy: { policy: 'no-referrer' },
  strictTransportSecurity: { maxAge: 31536000, includeSubDomains: true },
});

/** CORS allow-list from env; requests without Origin (curl, server-to-server) are allowed. */
export const corsPolicy = cors({
  origin(origin, cb) {
    if (!origin || config.corsOrigins.includes(origin)) return cb(null, true);
    cb(null, false);
  },
  credentials: false,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
  exposedHeaders: ['X-Request-Id', 'X-Cache', 'Server-Timing'],
  maxAge: 600,
});

const limitHandler = (_req: Request, _res: Response, next: NextFunction) => next(Errors.tooMany());

/** Global per-IP limit. */
export const apiLimiter = rateLimit({ windowMs: 60_000, limit: config.isTest ? 10_000 : config.RATE_LIMIT_PER_MIN, standardHeaders: 'draft-7', legacyHeaders: false, handler: limitHandler });
/** Stricter per-IP limit for the OTP endpoints (per-phone limit is in the auth service). */
export const authLimiter = rateLimit({ windowMs: 10 * 60_000, limit: config.isTest ? 10_000 : 30, standardHeaders: 'draft-7', legacyHeaders: false, handler: limitHandler });

/** Disable caching of API responses (they contain business data). */
export const noStore: RequestHandler = (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); };
