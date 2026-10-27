import { createApp } from './app.js';
import { env } from './config/env.js';
import { pool, readPool } from './db/pool.js';
import { logger } from './lib/logger.js';
import { redis } from './redis/client.js';

await redis.connect();
const server = createApp().listen(env.API_PORT, () => {
  logger.info(`API listening on port ${env.API_PORT}`);
});

async function shutdown(signal: string) {
  logger.info(`${signal} received, shutting down`);
  server.close();
  await Promise.allSettled([pool.end(), readPool.end(), redis.close()]);
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
