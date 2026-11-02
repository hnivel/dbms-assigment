import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureBuyers, prepareProduct } from '../../src/modules/lab/demo-data.js';
import { pool } from '../../src/db/pool.js';
import type { AppError } from '../../src/lib/errors.js';
import { readCart, setLineQuantity } from '../../src/modules/cart/cart.store.js';
import * as flashSales from '../../src/modules/flash-sales/flash-sales.service.js';
import { cancelOrder, checkout } from '../../src/modules/orders/orders.service.js';
import { redis } from '../../src/redis/client.js';

let productId: number;
let customers: number[];

const stockOf = async (id: number) =>
  (await pool.query<{ stock: number }>('SELECT stock FROM inventory WHERE product_id = $1', [id]))
    .rows[0]!.stock;

const orderCountOf = async (userId: number) =>
  (
    await pool.query<{ count: number }>('SELECT count(*)::int FROM orders WHERE user_id = $1', [
      userId,
    ])
  ).rows[0]!.count;

const cardCheckout = {
  addressId: null,
  paymentMethod: 'card' as const,
  simulatePaymentFailure: false,
};

beforeAll(async () => {
  await redis.connect();
  productId = await prepareProduct(1_000);
  customers = await ensureBuyers(40, 'integration-buyer');
  await redis.del(customers.map((id) => `cart:${id}`));
});

afterAll(async () => {
  await Promise.all([pool.end(), redis.close()]);
});

describe('checkout', () => {
  it('commits the order, decrements stock and empties the cart', async () => {
    const customer = customers[0]!;
    await setLineQuantity(customer, productId, 2);
    const stockBefore = await stockOf(productId);

    const order = await checkout(customer, cardCheckout);

    expect(order.status).toBe('paid');
    expect(await stockOf(productId)).toBe(stockBefore - 2);
    expect((await readCart(customer)).size).toBe(0);
  });

  it('rolls everything back when the payment fails', async () => {
    const customer = customers[1]!;
    await setLineQuantity(customer, productId, 2);
    const stockBefore = await stockOf(productId);
    const ordersBefore = await orderCountOf(customer);

    await expect(
      checkout(customer, { ...cardCheckout, simulatePaymentFailure: true }),
    ).rejects.toMatchObject({
      status: 402,
    });

    expect(await stockOf(productId)).toBe(stockBefore);
    expect(await orderCountOf(customer)).toBe(ordersBefore);
    expect((await readCart(customer)).get(productId)).toBe(2);
  });
});

describe('cancel', () => {
  it('returns the stock of a pending order', async () => {
    const customer = customers[2]!;
    await setLineQuantity(customer, productId, 3);
    const stockBefore = await stockOf(productId);

    const order = await checkout(customer, { ...cardCheckout, paymentMethod: 'cod' });
    expect(order.status).toBe('pending');
    expect(await stockOf(productId)).toBe(stockBefore - 3);

    expect((await cancelOrder(customer, order.id)).status).toBe('cancelled');
    expect(await stockOf(productId)).toBe(stockBefore);
  });
});

describe('flash sale under concurrency', () => {
  it.each(['postgres', 'redis'] as const)(
    'sells exactly the available units in %s mode',
    async (mode) => {
      const units = 5;
      const now = Date.now();
      const sale = await flashSales.create({
        productId,
        quantity: units,
        price: 100_000,
        startsAt: new Date(now - 60_000).toISOString(),
        endsAt: new Date(now + 60_000).toISOString(),
      });

      const outcomes = await Promise.allSettled(
        customers.map((customer) => flashSales.buy(sale.id, customer, mode)),
      );

      const sold = outcomes.filter((outcome) => outcome.status === 'fulfilled').length;
      const refused = outcomes.filter(
        (outcome) => outcome.status === 'rejected' && (outcome.reason as AppError).status === 409,
      ).length;
      expect(sold).toBe(units);
      expect(refused).toBe(customers.length - units);
    },
  );
});
