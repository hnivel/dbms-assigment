import { createClient } from 'redis';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

// Without the offline queue, commands fail at once while Redis is down, so callers can fall back
// to PostgreSQL instead of waiting for the reconnect.
export const redis = createClient({
  socket: { host: env.REDIS_HOST, port: env.REDIS_PORT },
  database: env.REDIS_DB,
  disableOfflineQueue: true,
});

redis.on('error', (error) => logger.error({ err: error }, 'Redis connection error'));
