import { Router } from 'express';
import type { HealthStatus } from '@bk-mart/shared';
import { pool } from '../../db/pool.js';
import { redis } from '../../redis/client.js';

export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  const [postgres, redisStatus] = await Promise.all([
    pool.query('SELECT 1').then(
      () => 'up' as const,
      () => 'down' as const,
    ),
    redis.ping().then(
      () => 'up' as const,
      () => 'down' as const,
    ),
  ]);
  const body: HealthStatus = {
    status: postgres === 'up' && redisStatus === 'up' ? 'ok' : 'degraded',
    postgres,
    redis: redisStatus,
  };
  res.status(body.status === 'ok' ? 200 : 503).json(body);
});
