import { redis } from '../redis/client.js';
import { logger } from './logger.js';

export type CacheStatus = 'HIT' | 'MISS';

/**
 * Cache-aside read: returns the cached JSON value if present, otherwise loads it,
 * stores it with the given expiry and returns it. `null` results are not cached.
 * A Redis failure falls back to the loader so the shop keeps working without the cache.
 */
export async function cached<T>(
  key: string,
  ttlSeconds: number,
  load: () => Promise<T | null>,
): Promise<{ value: T | null; status: CacheStatus }> {
  const hit = await redis.get(key).catch((error: unknown) => {
    logger.warn({ err: error, key }, 'cache read failed');
    return null;
  });
  if (hit !== null) return { value: JSON.parse(hit) as T, status: 'HIT' };

  const value = await load();
  if (value !== null) {
    await redis
      .set(key, JSON.stringify(value), { expiration: { type: 'EX', value: ttlSeconds } })
      .catch((error: unknown) => logger.warn({ err: error, key }, 'cache write failed'));
  }
  return { value, status: 'MISS' };
}

export async function invalidate(...keys: string[]): Promise<void> {
  await redis
    .del(keys)
    .catch((error: unknown) => logger.warn({ err: error, keys }, 'cache invalidation failed'));
}
