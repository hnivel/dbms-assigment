import type { Request, RequestHandler } from 'express';
import type { LoginInput, PublicUser, RegisterInput, UpdateProfileInput } from '@bk-mart/shared';
import { serviceUnavailable, unauthorized } from '../../lib/errors.js';
import { redis } from '../../redis/client.js';
import * as authService from './auth.service.js';

// A new session ID on every login prevents session fixation.
function startSession(req: Request, user: PublicUser): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.regenerate((error) => {
      if (error) return reject(error);
      req.session.user = { id: user.id, role: user.role };
      req.session.save((saveError) => (saveError ? reject(saveError) : resolve()));
    });
  });
}

function assertSessionStoreUp() {
  if (!redis.isReady) throw serviceUnavailable('Signing in is unavailable, try again shortly');
}

export const register: RequestHandler = async (req, res) => {
  assertSessionStoreUp();
  const user = await authService.register(res.locals.body as RegisterInput);
  await startSession(req, user);
  res.status(201).json(user);
};

export const login: RequestHandler = async (req, res) => {
  assertSessionStoreUp();
  const user = await authService.login(res.locals.body as LoginInput, req.ip ?? 'unknown');
  await startSession(req, user);
  res.json(user);
};

export const logout: RequestHandler = (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('sid').status(204).end();
  });
};

export const me: RequestHandler = async (req, res) => {
  const user = await authService.getUser(req.session.user!.id);
  if (!user) throw unauthorized();
  res.json(user);
};

export const updateMe: RequestHandler = async (req, res) => {
  const user = await authService.updateProfile(
    req.session.user!.id,
    res.locals.body as UpdateProfileInput,
  );
  if (!user) throw unauthorized();
  res.json(user);
};
