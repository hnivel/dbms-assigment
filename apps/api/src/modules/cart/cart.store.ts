import { redis } from '../../redis/client.js';
import { redisKeys, ttlSeconds } from '../../redis/keys.js';

/** Cart lines as stored in Redis: productId -> quantity. */
export type CartQuantities = Map<number, number>;

export async function readCart(userId: number): Promise<CartQuantities> {
  const fields = await redis.hGetAll(redisKeys.cart(userId));
  return new Map(
    Object.entries(fields).map(([productId, quantity]) => [Number(productId), Number(quantity)]),
  );
}

export async function readLineQuantity(userId: number, productId: number): Promise<number> {
  const quantity = await redis.hGet(redisKeys.cart(userId), String(productId));
  return quantity === null ? 0 : Number(quantity);
}

/** Every change resets the expiry, so a cart disappears after 7 days without changes. */
export async function setLineQuantity(userId: number, productId: number, quantity: number) {
  const key = redisKeys.cart(userId);
  await redis.multi().hSet(key, String(productId), quantity).expire(key, ttlSeconds.cart).exec();
}

/** Atomic HINCRBY, so concurrent additions are never lost; returns the new quantity. */
export async function incrementLine(
  userId: number,
  productId: number,
  quantity: number,
): Promise<number> {
  const key = redisKeys.cart(userId);
  const [newQuantity] = await redis
    .multi()
    .hIncrBy(key, String(productId), quantity)
    .expire(key, ttlSeconds.cart)
    .exec();
  return Number(newQuantity);
}

export async function removeLine(userId: number, productId: number): Promise<boolean> {
  const key = redisKeys.cart(userId);
  const [removed] = await redis
    .multi()
    .hDel(key, String(productId))
    .expire(key, ttlSeconds.cart)
    .exec();
  return Number(removed) === 1;
}

export async function clearCart(userId: number): Promise<void> {
  await redis.del(redisKeys.cart(userId));
}
