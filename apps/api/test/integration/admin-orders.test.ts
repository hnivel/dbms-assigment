import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureBuyers, prepareProduct } from '../../src/modules/lab/demo-data.js';
import { pool } from '../../src/db/pool.js';
import { setLineQuantity } from '../../src/modules/cart/cart.store.js';
import * as orders from '../../src/modules/orders/orders.service.js';
import { redis } from '../../src/redis/client.js';

let customer: number;
let productId: number;

beforeAll(async () => {
  await redis.connect();
  productId = await prepareProduct(100);
  [customer] = (await ensureBuyers(1, `admin-orders-${Date.now()}`)) as [number];
});

afterAll(async () => {
  await Promise.all([pool.end(), redis.close()]);
});

const placeOrder = async (paymentMethod: 'card' | 'cod') => {
  await setLineQuantity(customer, productId, 1);
  return orders.checkout(customer, {
    addressId: null,
    paymentMethod,
    simulatePaymentFailure: false,
  });
};

describe('admin order list', () => {
  it('filters by status and date range together', async () => {
    const pending = await placeOrder('cod');
    const today = new Date().toISOString().slice(0, 10);

    const result = await orders.listAllOrders({
      status: 'pending',
      from: today,
      to: today,
      page: 1,
      pageSize: 100,
    });

    expect(result.items.every((order) => order.status === 'pending')).toBe(true);
    expect(result.items.map((order) => order.id)).toContain(pending.id);

    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const empty = await orders.listAllOrders({ from: tomorrow, page: 1, pageSize: 10 });
    expect(empty.total).toBe(0);
  });

  it("shows any customer's order to the admin", async () => {
    const paid = await placeOrder('card');
    expect((await orders.getAnyOrder(paid.id)).items[0]!.productId).toBe(productId);
    await expect(orders.getAnyOrder(0)).rejects.toMatchObject({ status: 404 });
  });
});

const stockOf = async () =>
  (
    await pool.query<{ stock: number }>('SELECT stock FROM inventory WHERE product_id = $1', [
      productId,
    ])
  ).rows[0]!.stock;

describe('admin order status', () => {
  it('collects the payment of a cash-on-delivery order and ships it to delivery', async () => {
    const order = await placeOrder('cod');
    expect((await orders.updateOrderStatus(order.id, 'paid')).payment).toMatchObject({
      method: 'cod',
      status: 'succeeded',
    });
    await orders.updateOrderStatus(order.id, 'shipped');
    expect((await orders.updateOrderStatus(order.id, 'delivered')).status).toBe('delivered');

    await expect(orders.updateOrderStatus(order.id, 'cancelled')).rejects.toMatchObject({
      status: 409,
    });
  });

  it('refuses to skip steps', async () => {
    const order = await placeOrder('cod');
    await expect(orders.updateOrderStatus(order.id, 'shipped')).rejects.toMatchObject({
      status: 409,
    });
  });

  it('returns the stock and refunds the payment when a paid order is cancelled', async () => {
    const order = await placeOrder('card');
    const stockAfterOrder = await stockOf();

    const cancelled = await orders.updateOrderStatus(order.id, 'cancelled');

    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.payment?.status).toBe('refunded');
    expect(await stockOf()).toBe(stockAfterOrder + 1);
  });
});
