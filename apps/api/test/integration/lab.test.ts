import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/db/pool.js';
import { prepareProduct } from '../../src/modules/lab/demo-data.js';
import * as lab from '../../src/modules/lab/lab.service.js';
import { redis } from '../../src/redis/client.js';
import { redisKeys } from '../../src/redis/keys.js';

beforeAll(async () => {
  await redis.connect();
});

afterAll(async () => {
  await Promise.all([pool.end(), redis.close()]);
});

describe('flash sale race', () => {
  const buyers = 30;
  const units = 5;

  it('oversells with read-then-write under Read Committed', async () => {
    const result = await lab.raceFlashSale({ mode: 'naive', buyers, units });
    expect(result.oversold).toBeGreaterThan(0);
  });

  it.each([
    'postgres',
    'redis',
    'repeatable-read',
    'serializable',
    'for-update',
    'redis-watch',
  ] as const)('sells exactly the available units in %s mode', async (mode) => {
    const result = await lab.raceFlashSale({ mode, buyers, units });
    expect(result).toMatchObject({ sold: units, soldOut: buyers - units, failed: 0, oversold: 0 });
  });

  it('retries the losers of a conflict under Repeatable Read and with Redis WATCH', async () => {
    for (const mode of ['repeatable-read', 'redis-watch'] as const) {
      expect((await lab.raceFlashSale({ mode, buyers, units })).retries).toBeGreaterThan(0);
    }
  });

  it('refuses buyers immediately instead of waiting with NOWAIT', async () => {
    const result = await lab.raceFlashSale({ mode: 'nowait', buyers, units });
    expect(result.oversold).toBe(0);
    expect(result.busy).toBeGreaterThan(0);
  });
});

describe('flash sale overcommit (write skew)', () => {
  it.each(['read-committed', 'repeatable-read'] as const)(
    'lets concurrent admins promise more units than the stock under %s',
    async (isolationLevel) => {
      const result = await lab.raceFlashSaleOvercommit({ isolationLevel, admins: 5 });
      expect(result.overcommitted).toBeGreaterThan(0);
    },
  );

  it('keeps the promised units within the stock under Serializable', async () => {
    const result = await lab.raceFlashSaleOvercommit({ isolationLevel: 'serializable', admins: 5 });
    expect(result).toMatchObject({ created: 2, overcommitted: 0 });
  });
});

describe('order pickers', () => {
  const workers = 5;

  it('ships one order per picker, one after another with FOR UPDATE and in parallel with SKIP LOCKED', async () => {
    const queued = await lab.raceOrderPickers({ lock: 'for-update', workers });
    const parallel = await lab.raceOrderPickers({ lock: 'skip-locked', workers });

    expect(queued.claimed).toBe(workers);
    expect(parallel.claimed).toBe(workers);
    expect(queued.milliseconds).toBeGreaterThan(parallel.milliseconds * 2);
  });

  it('turns away pickers that find the order locked with NOWAIT', async () => {
    const result = await lab.raceOrderPickers({ lock: 'nowait', workers });
    expect(result).toMatchObject({ claimed: 1, busy: workers - 1 });
  });

  it('adds the units of the orders it places to the best-seller ranking', async () => {
    const productId = await prepareProduct(1);
    const rankedUnits = async () =>
      Number((await redis.zScore(redisKeys.bestsellers, String(productId))) ?? 0);
    const before = await rankedUnits();

    await lab.raceOrderPickers({ lock: 'skip-locked', workers });

    expect(await rankedUnits()).toBe(before + workers);
  });
});
