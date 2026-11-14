import { redis } from '../../redis/client.js';
import { redisKeys } from '../../redis/keys.js';

export interface UnitsSold {
  productId: number;
  quantity: number;
}

/** Negative quantities take units back out (cancelled orders). */
export async function addUnitsSold(lines: UnitsSold[]): Promise<void> {
  const transaction = redis.multi();
  for (const { productId, quantity } of lines) {
    transaction.zIncrBy(redisKeys.bestsellers, quantity, String(productId));
  }
  await transaction.exec();
}

export async function readTopProducts(limit: number): Promise<UnitsSold[]> {
  const entries = await redis.zRangeWithScores(redisKeys.bestsellers, 0, limit - 1, { REV: true });
  return entries
    .map((entry) => ({ productId: Number(entry.value), quantity: entry.score }))
    .filter((entry) => entry.quantity > 0);
}

/** 1-based position among products with units sold, or null when it has none. */
export async function readRank(productId: number): Promise<number | null> {
  const [rank, score] = await redis
    .multi()
    .zRevRank(redisKeys.bestsellers, String(productId))
    .zScore(redisKeys.bestsellers, String(productId))
    .exec();
  return rank === null || !(Number(score) > 0) ? null : Number(rank) + 1;
}

export async function replaceRanking(lines: UnitsSold[]): Promise<void> {
  const transaction = redis.multi().del(redisKeys.bestsellers);
  if (lines.length > 0) {
    transaction.zAdd(
      redisKeys.bestsellers,
      lines.map((line) => ({ score: line.quantity, value: String(line.productId) })),
    );
  }
  await transaction.exec();
}
