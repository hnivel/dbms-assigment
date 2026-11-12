import { redis } from '../redis/client.js';
import { logger } from './logger.js';

export type CacheStatus = 'HIT' | 'MISS';

interface Entry<T> {
  generation: string;
  value: T;
}

const ownGeneration = (key: string) => `${key}:generation`;

/**
 * Cache-aside read: returns the cached JSON value if present, otherwise loads it,
 * stores it with the given expiry and returns it. `null` results are not cached.
 * A Redis failure falls back to the loader so the shop keeps working without the cache.
 *
 * Each entry records the generation it was built for, which invalidation bumps. A load that
 * started before an invalidation writes the old generation, so its stale value is never served.
 * Several keys can share one generation key, so a single bump invalidates all of them.
 */
export async function cached<T>(
  key: string,
  ttlSeconds: number,
  load: () => Promise<T | null>,
  generationKey = ownGeneration(key),
): Promise<{ value: T | null; status: CacheStatus }> {
  const [hit, currentGeneration] = await redis
    .mGet([key, generationKey])
    .catch((error: unknown) => {
      logger.warn({ err: error, key }, 'cache read failed');
      return [null, null];
    });
  const generation = currentGeneration ?? '0';
  if (hit) {
    const entry = JSON.parse(hit) as Entry<T>;
    if (entry.generation === generation) return { value: entry.value, status: 'HIT' };
  }

  const value = await load();
  if (value !== null) {
    const entry: Entry<T> = { generation, value };
    await redis
      .set(key, JSON.stringify(entry), { expiration: { type: 'EX', value: ttlSeconds } })
      .catch((error: unknown) => logger.warn({ err: error, key }, 'cache write failed'));
  }
  return { value, status: 'MISS' };
}

/** Bumps the generations of the given keys and of every key sharing `sharedGenerations`. */
export async function invalidate(keys: string[], sharedGenerations: string[] = []): Promise<void> {
  const transaction = redis.multi();
  for (const key of keys) transaction.incr(ownGeneration(key)).del(key);
  for (const generationKey of sharedGenerations) transaction.incr(generationKey);
  await transaction
    .exec()
    .catch((error: unknown) => logger.warn({ err: error, keys }, 'cache invalidation failed'));
}
