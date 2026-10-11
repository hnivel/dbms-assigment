import { pino } from 'pino';
import { env, isProduction } from '../config/env.js';

export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
  redact: ['req.headers.cookie', 'res.headers["set-cookie"]', '*.password', '*.passwordHash'],
  ...(isProduction ? {} : { transport: { target: 'pino-pretty', options: { singleLine: true } } }),
});
