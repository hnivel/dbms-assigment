import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/db/pool.js';
import { prepareProduct } from '../../src/modules/lab/demo-data.js';
import { getDetail } from '../../src/modules/products/products.service.js';
import { redis } from '../../src/redis/client.js';
import { redisKeys } from '../../src/redis/keys.js';

const BOOST = 1_000_000_000;
let productId: number;

beforeAll(async () => {
  await redis.connect();
  productId = await prepareProduct(1);
});

afterAll(async () => {
  await Promise.all([pool.end(), redis.close()]);
});

describe('product rank', () => {
  it('shows the position in the best-seller ranking, fresh even when the page is cached', async () => {
    await getDetail(productId);
    await redis.zIncrBy(redisKeys.bestsellers, BOOST, String(productId));
    try {
      const { product, cache } = await getDetail(productId);
      expect(cache).toBe('HIT');
      expect(product.rank).toBe(1);
    } finally {
      await redis.zIncrBy(redisKeys.bestsellers, -BOOST, String(productId));
    }
  });

  it('has no rank without units sold', async () => {
    const member = String(productId);
    const score = await redis.zScore(redisKeys.bestsellers, member);
    await redis.zAdd(redisKeys.bestsellers, { score: 0, value: member });
    try {
      expect((await getDetail(productId)).product.rank).toBeNull();
    } finally {
      if (score === null) await redis.zRem(redisKeys.bestsellers, member);
      else await redis.zAdd(redisKeys.bestsellers, { score, value: member });
    }
  });
});
