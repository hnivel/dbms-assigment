import { setTimeout as sleep } from 'node:timers/promises';
import type pg from 'pg';
import { WatchError } from 'redis';
import type {
  CreateFlashSaleInput,
  FlashSale,
  FlashSaleBuyMode,
  IsolationLevel,
  OrderDetail,
  RowLock,
} from '@bk-mart/shared';
import { isProduction } from '../../config/env.js';
import {
  isLockNotAvailable,
  withRetriedTransaction,
  withTransaction,
} from '../../db/transaction.js';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { redis } from '../../redis/client.js';
import { redisKeys } from '../../redis/keys.js';
import { addUnitsSold } from '../bestsellers/bestsellers.store.js';
import * as orders from '../orders/orders.repository.js';
import { invalidateProductCache } from '../products/products.service.js';
import * as repository from './flash-sales.repository.js';

const soldOut = () => new AppError(409, 'SOLD_OUT', 'This flash sale is sold out or not running');
const busy = () => new AppError(409, 'BUSY', 'Another buyer is holding this sale, try again');

/** Time between reading the counter and writing it back, so concurrent buyers overlap. */
export const RACE_WINDOW_MS = 20;

/**
 * Two admins creating sales for one product at the same moment both see the same free units;
 * only Serializable notices that their inserts together break the stock limit (write skew).
 * The lab passes `raceWindowMs` so the two checks reliably overlap.
 */
export const reserveSaleUnits = (
  input: CreateFlashSaleInput,
  isolationLevel: IsolationLevel,
  raceWindowMs = 0,
) =>
  withRetriedTransaction(async (client) => {
    const stock = await repository.findProductStock(input.productId, client);
    if (stock === null) throw notFound('Product not found');
    const promised = await repository.sumUnsoldOverlappingSaleUnits(input, client);
    if (promised + input.quantity > stock) {
      throw conflict(`Only ${Math.max(0, stock - promised)} units are free for a flash sale`);
    }
    await sleep(raceWindowMs);
    return repository.insertFlashSale(input, client);
  }, isolationLevel);

export async function create(input: CreateFlashSaleInput): Promise<FlashSale> {
  const { result: id } = await reserveSaleUnits(input, 'serializable');
  await redis.set(redisKeys.flashSaleStock(id), input.quantity, {
    expiration: { type: 'EXAT', value: Math.ceil(Date.parse(input.endsAt) / 1000) },
  });
  return (await repository.findFlashSale(id))!;
}

export const listActive = () => repository.listActiveFlashSales();

/** One unit per purchase, paid at the sale price, recorded as a normal order. */
async function placeFlashOrder(
  userId: number,
  sale: { productId: number; price: number },
  client: pg.PoolClient,
) {
  const line = { productId: sale.productId, quantity: 1, unitPrice: sale.price };
  const orderId = await orders.insertOrder({ userId, addressId: null, total: sale.price }, client);
  await orders.insertOrderItems(orderId, [line], client);
  await orders.adjustStock([line], client);
  await orders.insertPayment({ orderId, method: 'card', amount: sale.price }, client);
  await orders.setOrderStatus(orderId, 'paid', client);
  return orderId;
}

interface Purchase {
  orderId: number;
  productId: number;
  retries: number;
}

/** Takes one unit with a single conditional UPDATE: the row lock makes concurrent buyers queue. */
const buyAtomically = (saleId: number, userId: number) =>
  withTransaction(async (client) => {
    const sale = await repository.claimUnit(saleId, client);
    if (!sale) throw soldOut();
    const orderId = await placeFlashOrder(userId, sale, client);
    return { orderId, productId: sale.productId, retries: 0 };
  });

/** Reads the counter, decides in the application, then writes an absolute value back. */
async function readThenWrite(
  saleId: number,
  userId: number,
  client: pg.PoolClient,
  lock?: RowLock,
) {
  const sale = await repository.readRemaining(saleId, client, lock);
  if (!sale || sale.remaining <= 0) throw soldOut();
  await sleep(RACE_WINDOW_MS);
  await repository.writeRemaining(saleId, sale.remaining - 1, client);
  const orderId = await placeFlashOrder(
    userId,
    { productId: sale.product_id, price: sale.price },
    client,
  );
  return { orderId, productId: sale.product_id };
}

/** Read Committed lets every buyer read the same count and overwrite each other: oversells. */
const buyUnderIsolation =
  (isolationLevel: IsolationLevel) => async (saleId: number, userId: number) => {
    const { result, retries } = await withRetriedTransaction(
      (client) => readThenWrite(saleId, userId, client),
      isolationLevel,
    );
    return { ...result, retries };
  };

const buyWithRowLock = (lock: RowLock) => async (saleId: number, userId: number) => {
  try {
    const result = await withTransaction((client) => readThenWrite(saleId, userId, client, lock));
    return { ...result, retries: 0 };
  } catch (error) {
    if (isLockNotAvailable(error)) throw busy();
    throw error;
  }
};

/** Redis rejects losers atomically; only winners reach the PostgreSQL transaction. */
async function buyWithRedisGate(saleId: number, userId: number) {
  const key = redisKeys.flashSaleStock(saleId);
  if ((await redis.decr(key)) < 0) {
    await redis.incr(key);
    throw soldOut();
  }
  return finishAfterRedisClaim(key, saleId, userId, 0);
}

/**
 * Optimistic check-and-set: WATCH the counter, read it, and decrement it in MULTI/EXEC.
 * EXEC fails with a WatchError when another buyer changed the counter first, so we retry.
 * WATCH belongs to a connection, so every buyer needs its own.
 */
async function buyWithRedisWatch(saleId: number, userId: number) {
  const key = redisKeys.flashSaleStock(saleId);
  const connection = await redis.duplicate().connect();
  let retries = 0;
  try {
    for (; ; retries++) {
      await connection.watch(key);
      if (Number(await connection.get(key)) <= 0) {
        await connection.unwatch();
        throw soldOut();
      }
      await sleep(RACE_WINDOW_MS);
      try {
        await connection.multi().decr(key).exec();
        break;
      } catch (error) {
        if (!(error instanceof WatchError)) throw error;
      }
    }
  } finally {
    connection.destroy();
  }
  return finishAfterRedisClaim(key, saleId, userId, retries);
}

async function finishAfterRedisClaim(key: string, saleId: number, userId: number, retries: number) {
  try {
    return { ...(await buyAtomically(saleId, userId)), retries };
  } catch (error) {
    await redis.incr(key);
    throw error;
  }
}

const purchasers: Record<FlashSaleBuyMode, (saleId: number, userId: number) => Promise<Purchase>> =
  {
    postgres: buyAtomically,
    redis: buyWithRedisGate,
    naive: buyUnderIsolation('read-committed'),
    'repeatable-read': buyUnderIsolation('repeatable-read'),
    serializable: buyUnderIsolation('serializable'),
    'for-update': buyWithRowLock('for-update'),
    nowait: buyWithRowLock('nowait'),
    'redis-watch': buyWithRedisWatch,
  };

export async function purchase(
  saleId: number,
  userId: number,
  mode: FlashSaleBuyMode,
): Promise<Purchase> {
  if (mode === 'naive' && isProduction) throw badRequest('The naive mode is a demo only');
  const result = await purchasers[mode](saleId, userId);

  await Promise.all([
    addUnitsSold([{ productId: result.productId, quantity: 1 }]),
    invalidateProductCache(result.productId),
  ]).catch((error: unknown) => logger.warn({ err: error }, 'post-flash-sale Redis update failed'));
  return result;
}

export async function buy(
  saleId: number,
  userId: number,
  mode: FlashSaleBuyMode,
): Promise<OrderDetail> {
  const { orderId } = await purchase(saleId, userId, mode);
  return (await orders.findOrderDetail(orderId, userId))!;
}
