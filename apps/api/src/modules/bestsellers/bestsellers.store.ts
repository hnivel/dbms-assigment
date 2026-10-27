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
