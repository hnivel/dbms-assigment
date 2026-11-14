import {
  MAX_CART_LINE_QUANTITY,
  type AdminOrderQuery,
  type AdminOrderSummary,
  type CheckoutInput,
  type OrderDetail,
  type OrderStatus,
  type OrderSummary,
  type Paginated,
  type PaginationQuery,
  type RowLock,
} from '@bk-mart/shared';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { setTimeout as sleep } from 'node:timers/promises';
import { isProduction } from '../../config/env.js';
import { isLockNotAvailable, withTransaction } from '../../db/transaction.js';
import {
  badRequest,
  conflict,
  notFound,
  paymentFailed,
  tooManyRequests,
} from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { redis } from '../../redis/client.js';
import { redisKeys, ttlSeconds } from '../../redis/keys.js';
import { addUnitsSold } from '../bestsellers/bestsellers.store.js';
import { readCart, removeOrderedLines } from '../cart/cart.store.js';
import { returnUnitToGate } from '../flash-sales/flash-sales.service.js';
import { invalidateProductCache } from '../products/products.service.js';
import * as repository from './orders.repository.js';

const CHECKOUTS_PER_MINUTE = 5;

// Deletes the lock only if it is still ours: after its expiry it may belong to a later checkout.
const RELEASE_LOCK = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
  return 0`;

const toCents = (amount: number) => Math.round(amount * 100);

async function enforceCheckoutRateLimit(userId: number) {
  const now = Date.now();
  const key = redisKeys.checkoutRate(userId, Math.floor(now / 60_000));
  const [attempts] = await redis
    .multi()
    .incr(key)
    .expire(key, ttlSeconds.checkoutRate, 'NX')
    .exec();
  if (Number(attempts) > CHECKOUTS_PER_MINUTE) {
    const secondsLeft = Math.ceil((60_000 - (now % 60_000)) / 1000);
    throw tooManyRequests(`Too many checkout attempts, try again in ${secondsLeft} seconds`);
  }
}

/** Redis is only touched after COMMIT, so it never reflects an order that does not exist. */
async function afterOrderPlaced(userId: number, lines: repository.OrderLine[]) {
  await Promise.all([
    removeOrderedLines(userId, new Map(lines.map((line) => [line.productId, line.quantity]))),
    addUnitsSold(lines),
    invalidateProductCache(...lines.map((line) => line.productId)),
  ]).catch((error: unknown) => logger.warn({ err: error }, 'post-checkout Redis update failed'));
}

export async function checkout(userId: number, input: CheckoutInput): Promise<OrderDetail> {
  await enforceCheckoutRateLimit(userId);
  const lock = redisKeys.checkoutLock(userId);
  const token = randomUUID();
  const acquired = await redis.set(lock, token, {
    condition: 'NX',
    expiration: { type: 'EX', value: ttlSeconds.checkoutLock },
  });
  if (acquired === null) throw conflict('A checkout of this cart is already in progress');
  try {
    return await placeOrder(userId, input);
  } finally {
    await redis.eval(RELEASE_LOCK, { keys: [lock], arguments: [token] });
  }
}

/** Runs under the checkout lock, which covers clearing the cart so a second submit finds it empty. */
async function placeOrder(userId: number, input: CheckoutInput): Promise<OrderDetail> {
  const cart = await readCart(userId);
  if (cart.size === 0) throw badRequest('Cart is empty');

  const { orderId, lines } = await withTransaction(async (client) => {
    const shippingAddress =
      input.addressId === null
        ? null
        : await repository.findShippingAddress(input.addressId, userId, client);
    if (input.addressId !== null && !shippingAddress) throw notFound('Address not found');

    const stock = await repository.lockInventory([...cart.keys()], client);
    const lines = [...cart].map(([productId, quantity]) => {
      if (quantity < 1 || quantity > MAX_CART_LINE_QUANTITY) {
        throw conflict(
          `Quantity of product ${productId} must be between 1 and ${MAX_CART_LINE_QUANTITY}`,
        );
      }
      const product = stock.get(productId);
      if (!product || !product.isActive) {
        throw conflict(`Product ${productId} is no longer available`);
      }
      if (product.stock < quantity) {
        throw conflict(`Only ${product.stock} left of ${product.name}`);
      }
      return { productId, quantity, unitPrice: product.price };
    });
    const total =
      lines.reduce((sum, line) => sum + toCents(line.unitPrice) * line.quantity, 0) / 100;

    const orderId = await repository.insertOrder(
      { userId, addressId: input.addressId, shippingAddress, total },
      client,
    );
    await repository.insertOrderItems(orderId, lines, client);
    await repository.adjustStock(lines, client);

    if (input.paymentMethod === 'card') {
      if (input.simulatePaymentFailure && !isProduction) throw paymentFailed();
      await repository.insertPayment({ orderId, method: 'card', amount: total }, client);
      await repository.setOrderStatus(orderId, 'paid', client);
    }
    return { orderId, lines };
  });

  await afterOrderPlaced(userId, lines);
  return (await repository.findOrderDetail(orderId, userId))!;
}

export async function listOrders(
  userId: number,
  query: PaginationQuery,
): Promise<Paginated<OrderSummary>> {
  const { items, total } = await repository.listUserOrders(userId, query);
  return { items, total, page: query.page, pageSize: query.pageSize };
}

export async function getOrder(userId: number, orderId: number): Promise<OrderDetail> {
  const order = await repository.findOrderDetail(orderId, userId);
  if (!order) throw notFound('Order not found');
  return order;
}

interface ReturnedOrder {
  lines: { productId: number; quantity: number }[];
  flashSaleId: number | null;
}

/** Puts a cancelled order's units back into stock and, for a flash-sale order, back on sale. */
async function returnOrderUnits(orderId: number, client: pg.PoolClient): Promise<ReturnedOrder> {
  const lines = await repository.findOrderLines(orderId, client);
  await repository.adjustStock(
    lines.map((line) => ({ ...line, quantity: -line.quantity })),
    client,
  );
  return { lines, flashSaleId: await repository.returnFlashSaleUnits(orderId, client) };
}

/** Redis mirrors of the returned units, touched only after COMMIT. */
async function afterOrderCancelled({ lines, flashSaleId }: ReturnedOrder) {
  await Promise.all([
    addUnitsSold(lines.map((line) => ({ ...line, quantity: -line.quantity }))),
    invalidateProductCache(...lines.map((line) => line.productId)),
    flashSaleId !== null && returnUnitToGate(flashSaleId),
  ]).catch((error: unknown) => logger.warn({ err: error }, 'post-cancel Redis update failed'));
}

export async function cancelOrder(userId: number, orderId: number): Promise<OrderDetail> {
  const returned = await withTransaction(async (client) => {
    const status = await repository.lockUserOrder(orderId, userId, client);
    if (status === null) throw notFound('Order not found');
    if (status !== 'pending') throw conflict(`A ${status} order can no longer be cancelled`);

    await repository.setOrderStatus(orderId, 'cancelled', client);
    return returnOrderUnits(orderId, client);
  });

  await afterOrderCancelled(returned);
  return getOrder(userId, orderId);
}

export async function listAllOrders(query: AdminOrderQuery): Promise<Paginated<AdminOrderSummary>> {
  const { items, total } = await repository.listAllOrders(query);
  return { items, total, page: query.page, pageSize: query.pageSize };
}

export async function getAnyOrder(orderId: number): Promise<OrderDetail> {
  const ownerId = await repository.findOrderOwner(orderId);
  if (ownerId === null) throw notFound('Order not found');
  return getOrder(ownerId, orderId);
}

const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['paid', 'cancelled'],
  paid: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

export async function updateOrderStatus(orderId: number, next: OrderStatus): Promise<OrderDetail> {
  const returned = await withTransaction(async (client) => {
    const order = await repository.lockOrder(orderId, client);
    if (!order) throw notFound('Order not found');
    if (!ALLOWED_TRANSITIONS[order.status].includes(next)) {
      throw conflict(`A ${order.status} order cannot become ${next}`);
    }

    // Only cash-on-delivery orders are still pending, so their payment is collected now.
    if (next === 'paid') {
      await repository.insertPayment({ orderId, method: 'cod', amount: order.total }, client);
    }
    await repository.setOrderStatus(orderId, next, client);
    if (next !== 'cancelled') return null;
    if (order.status === 'paid') await repository.refundPayment(orderId, client);
    return returnOrderUnits(orderId, client);
  });

  if (returned) await afterOrderCancelled(returned);
  return getAnyOrder(orderId);
}

/**
 * A warehouse picker takes the oldest paid order and marks it shipped. `packingMs` keeps the
 * row locked as long as packing takes, which is what concurrent pickers contend for.
 */
export async function claimNextOrderToShip(lock: RowLock, packingMs = 0): Promise<number | null> {
  try {
    return await withTransaction(async (client) => {
      const orderId = await repository.lockNextPaidOrder(lock, client);
      if (orderId === null) return null;
      await sleep(packingMs);
      await repository.setOrderStatus(orderId, 'shipped', client);
      return orderId;
    });
  } catch (error) {
    if (isLockNotAvailable(error)) throw conflict('Another picker is holding this order');
    throw error;
  }
}
