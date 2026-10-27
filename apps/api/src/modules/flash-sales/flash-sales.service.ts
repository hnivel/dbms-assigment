import { setTimeout as sleep } from 'node:timers/promises';
import type pg from 'pg';
import type {
  CreateFlashSaleInput,
  FlashSale,
  FlashSaleBuyMode,
  OrderDetail,
} from '@bk-mart/shared';
import { isProduction } from '../../config/env.js';
import { pool } from '../../db/pool.js';
import { withTransaction } from '../../db/transaction.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { redis } from '../../redis/client.js';
import { redisKeys } from '../../redis/keys.js';
import { addUnitsSold } from '../bestsellers/bestsellers.store.js';
import * as orders from '../orders/orders.repository.js';
import { invalidateProductCache } from '../products/products.service.js';
import * as repository from './flash-sales.repository.js';

const soldOut = () => conflict('This flash sale is sold out or not running');

export async function create(input: CreateFlashSaleInput): Promise<FlashSale> {
  const stock = await repository.findProductStock(input.productId);
  if (stock === null) throw notFound('Product not found');
  if (input.quantity > stock) throw conflict(`Only ${stock} units of this product are in stock`);

  const id = await repository.insertFlashSale(input);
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

const buyWithPostgres = (saleId: number, userId: number) =>
  withTransaction(async (client) => {
    const sale = await repository.claimUnit(saleId, client);
    if (!sale) throw soldOut();
    return { orderId: await placeFlashOrder(userId, sale, client), productId: sale.productId };
  });

/** Redis rejects losers atomically; only winners reach the PostgreSQL transaction. */
async function buyWithRedisGate(saleId: number, userId: number) {
  const key = redisKeys.flashSaleStock(saleId);
  if ((await redis.decr(key)) < 0) {
    await redis.incr(key);
    throw soldOut();
  }
  try {
    return await buyWithPostgres(saleId, userId);
  } catch (error) {
    await redis.incr(key);
    throw error;
  }
}

// Read, wait, then write an absolute value: concurrent buyers read the same count and oversell.
async function buyNaively(saleId: number, userId: number) {
  const sale = await repository.readRemaining(saleId, pool);
  if (!sale || sale.remaining <= 0) throw soldOut();
  await sleep(20);
  await repository.writeRemaining(saleId, sale.remaining - 1, pool);
  return withTransaction(async (client) => ({
    orderId: await placeFlashOrder(
      userId,
      { productId: sale.product_id, price: sale.price },
      client,
    ),
    productId: sale.product_id,
  }));
}

export async function buy(
  saleId: number,
  userId: number,
  mode: FlashSaleBuyMode,
): Promise<OrderDetail> {
  if (mode === 'naive' && isProduction) throw badRequest('The naive mode is a demo only');
  const buyers = { postgres: buyWithPostgres, redis: buyWithRedisGate, naive: buyNaively };
  const { orderId, productId } = await buyers[mode](saleId, userId);

  await Promise.all([
    addUnitsSold([{ productId, quantity: 1 }]),
    invalidateProductCache(productId),
  ]).catch((error: unknown) => logger.warn({ err: error }, 'post-flash-sale Redis update failed'));
  return (await orders.findOrderDetail(orderId, userId))!;
}
