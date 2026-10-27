import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureBuyers, prepareProduct } from '../../scripts/demo-buyers.js';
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
