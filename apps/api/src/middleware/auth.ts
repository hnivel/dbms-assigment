import type { RequestHandler } from 'express';
import type { UserRole } from '@bk-mart/shared';
import { forbidden, unauthorized } from '../lib/errors.js';

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.session?.user) return next(unauthorized());
  next();
};

export function requireRole(role: UserRole): RequestHandler {
  return (req, _res, next) => {
    const user = req.session?.user;
    if (!user) return next(unauthorized());
    if (user.role !== role) return next(forbidden());
    next();
  };
}
