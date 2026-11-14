import { RedisStore } from 'connect-redis';
import type { RequestHandler } from 'express';
import session from 'express-session';
import { env, isProduction } from './config/env.js';
import { redis } from './redis/client.js';

const redisSession = session({
  name: 'sid',
  store: new RedisStore({ client: redis, prefix: 'session:', ttl: env.SESSION_TTL_SECONDS }),
  secret: env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  // Every response refreshes the expiry, so the session ends after 30 minutes of inactivity.
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    maxAge: env.SESSION_TTL_SECONDS * 1000,
  },
});

/** While Redis is down, requests go on without a session: browsing works, signed-in pages answer 401. */
export const sessionMiddleware: RequestHandler = (req, res, next) =>
  redisSession(req, res, (error?: unknown) => next(redis.isReady ? error : undefined));
