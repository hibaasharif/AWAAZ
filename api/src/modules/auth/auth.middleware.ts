import type { RequestHandler } from 'express';
import { Errors } from '../../platform/errors';
import { getContext, setContext, type Role } from '../../platform/context';
import { verifyAccess } from './auth.service';

/** Verifies the Bearer JWT and puts the identity (and tenant) into the request context. */
export const authenticate: RequestHandler = (req, _res, next) => {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) return next(Errors.unauthorized());
  try {
    const c = verifyAccess(h.slice(7));
    if (c.role === 'owner' && !c.tid) return next(Errors.unauthorized('Invalid token'));
    // tenantId comes ONLY from the verified token. Anything the client sends is ignored.
    setContext({ userId: c.sub, role: c.role, tenantId: c.role === 'owner' ? c.tid : undefined, phone: c.phone });
    next();
  } catch {
    next(Errors.unauthorized('Invalid or expired token'));
  }
};

/** Role-based authorization. */
export const requireRole = (...roles: Role[]): RequestHandler => (_req, _res, next) => {
  const role = getContext()?.role;
  if (!role || !roles.includes(role)) return next(Errors.forbidden('This action is not allowed for your role'));
  next();
};
