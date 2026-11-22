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
  isCheckViolation,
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
  sale: { id: number; productId: number; price: number },
  client: pg.PoolClient,
) {
  const line = { productId: sale.productId, quantity: 1, unitPrice: sale.price };
  const orderId = await orders.insertOrder(
    { userId, addressId: null, flashSaleId: sale.id, total: sale.price },
    client,
  );
  await orders.insertOrderItems(orderId, [line], client);
  // The sale's units are not reserved, so ordinary orders may have taken the last stock.
  await orders.adjustStock([line], client).catch((error: unknown) => {
    throw isCheckViolation(error) ? soldOut() : error;
  });
  await orders.insertPayment({ orderId, method: 'card', amount: sale.price }, client);
  await orders.setOrderStatus(orderId, 'paid', client);
  return orderId;
}

interface Purchase {
  orderId: number;
  productId: number;
  remaining: number;
  retries: number;
}

/** Takes one unit with a single conditional UPDATE: the row lock makes concurrent buyers queue. */
const buyAtomically = (saleId: number, userId: number) =>
  withTransaction(async (client) => {
    const sale = await repository.claimUnit(saleId, client);
    if (!sale) throw soldOut();
    const orderId = await placeFlashOrder(userId, { id: saleId, ...sale }, client);
    return { orderId, productId: sale.productId, remaining: sale.remaining, retries: 0 };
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
    { id: saleId, productId: sale.product_id, price: sale.price },
    client,
  );
  return { orderId, productId: sale.product_id, remaining: sale.remaining - 1 };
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

// Lua runs atomically in Redis: the check and the decrement cannot interleave with other buyers,
// and a missing counter is reported (-2) instead of being created by DECR.
const TAKE_UNIT = `
  local remaining = redis.call('GET', KEYS[1])
  if not remaining then return -2 end
  if tonumber(remaining) <= 0 then return -1 end
  return redis.call('DECR', KEYS[1])`;
const COUNTER_MISSING = -2;

// Gives a unit back only while the counter exists, so an expired sale leaves no key behind.
const RETURN_UNIT = `
  if redis.call('EXISTS', KEYS[1]) == 0 then return nil end
  return redis.call('INCR', KEYS[1])`;

const returnUnit = (key: string) => redis.eval(RETURN_UNIT, { keys: [key] });

/**
 * Copies the committed count onto the Redis gate, which repairs a unit the gate took for a
 * purchase that never committed. PostgreSQL still refuses any unit the copy overstates.
 */
const syncGate = (saleId: number, remaining: number) =>
  redis.set(redisKeys.flashSaleStock(saleId), remaining, {
    condition: 'XX',
    expiration: 'KEEPTTL',
  });

/** After a cancelled flash-sale order commits, its unit goes back to the Redis gate too. */
export const returnUnitToGate = (saleId: number) => returnUnit(redisKeys.flashSaleStock(saleId));

/**
 * Recreates a lost counter (Redis restarted without it, or it was evicted) from the system of
 * record. NX keeps a counter that another buyer recreated first.
 */
async function restoreCounter(saleId: number, key: string) {
  const sale = await repository.findRunningSaleCounter(saleId);
  if (!sale) throw soldOut();
  await redis.set(key, sale.remaining, {
    condition: 'NX',
    expiration: { type: 'EXAT', value: Math.ceil(sale.endsAt.getTime() / 1000) },
  });
}

/** Redis rejects losers atomically; only winners reach the PostgreSQL transaction. */
async function buyWithRedisGate(saleId: number, userId: number) {
  const key = redisKeys.flashSaleStock(saleId);
  let taken = Number(await redis.eval(TAKE_UNIT, { keys: [key] }));
  if (taken === COUNTER_MISSING) {
    await restoreCounter(saleId, key);
    taken = Number(await redis.eval(TAKE_UNIT, { keys: [key] }));
  }
  if (taken < 0) throw soldOut();
  return finishAfterRedisClaim(key, saleId, userId, 0);
}

/**
 * Optimistic check-and-set: WATCH the counter, read it, and decrement it in MULTI/EXEC.
 * EXEC fails with a WatchError when another buyer changed the counter first, so we retry.
 * WATCH belongs to a connection, so every buyer needs its own.
 */
async function buyWithRedisWatch(saleId: number, userId: number) {
  const key = redisKeys.flashSaleStock(saleId);
  if (!(await redis.exists(key))) await restoreCounter(saleId, key);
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
    await returnUnit(key);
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
    syncGate(saleId, result.remaining),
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
