import { createClient } from 'redis';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

export const redis = createClient({
  socket: { host: env.REDIS_HOST, port: env.REDIS_PORT },
});

redis.on('error', (error) => logger.error({ err: error }, 'Redis connection error'));
