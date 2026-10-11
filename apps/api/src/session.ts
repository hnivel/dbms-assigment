import { RedisStore } from 'connect-redis';
import session from 'express-session';
import { env, isProduction } from './config/env.js';
import { redis } from './redis/client.js';

export const sessionMiddleware = session({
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
