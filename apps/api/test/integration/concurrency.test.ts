import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureBuyers } from '../../src/modules/lab/demo-data.js';
import { pool } from '../../src/db/pool.js';
import type { AppError } from '../../src/lib/errors.js';
import * as cart from '../../src/modules/cart/cart.service.js';
import { readCart, setLineQuantity } from '../../src/modules/cart/cart.store.js';
import { cancelOrder, checkout } from '../../src/modules/orders/orders.service.js';
import { redis } from '../../src/redis/client.js';

let customers: number[];
let productA: number;
let productB: number;
let originalStock: Map<number, number>;

const cardCheckout = {
  addressId: null,
  paymentMethod: 'card' as const,
  simulatePaymentFailure: false,
};

const setStock = (productId: number, stock: number) =>
  pool.query('UPDATE inventory SET stock = $2 WHERE product_id = $1', [productId, stock]);

const stockOf = async (productId: number) =>
  (
    await pool.query<{ stock: number }>('SELECT stock FROM inventory WHERE product_id = $1', [
      productId,
    ])
  ).rows[0]!.stock;

const orderCountOf = async (userId: number) =>
  (
    await pool.query<{ count: number }>('SELECT count(*)::int FROM orders WHERE user_id = $1', [
      userId,
    ])
  ).rows[0]!.count;

const statusesOf = (outcomes: PromiseSettledResult<unknown>[]) =>
  outcomes.map((outcome) =>
    outcome.status === 'fulfilled' ? 200 : (outcome.reason as AppError).status,
  );

beforeAll(async () => {
  await redis.connect();
  customers = await ensureBuyers(30, `concurrency-${Date.now()}`);
  const { rows } = await pool.query<{ id: number; stock: number }>(
    `SELECT p.id, i.stock FROM products p JOIN inventory i ON i.product_id = p.id
     WHERE p.is_active ORDER BY p.id LIMIT 2`,
  );
  [productA, productB] = rows.map((row) => row.id) as [number, number];
  originalStock = new Map(rows.map((row) => [row.id, row.stock]));
});

afterAll(async () => {
  for (const [productId, stock] of originalStock) await setStock(productId, stock);
  await Promise.all([pool.end(), redis.close()]);
});

describe('checkout under concurrency', () => {
  it('sells the last units exactly once', async () => {
    const units = 3;
    await setStock(productA, units);
    const buyers = customers.slice(0, 10);
    await Promise.all(buyers.map((customer) => setLineQuantity(customer, productA, 1)));

    const statuses = statusesOf(
      await Promise.allSettled(buyers.map((customer) => checkout(customer, cardCheckout))),
    );

    expect(statuses.filter((status) => status === 200)).toHaveLength(units);
    expect(statuses.filter((status) => status === 409)).toHaveLength(buyers.length - units);
    expect(await stockOf(productA)).toBe(0);
  });

  it('does not deadlock when checkouts and cancellations lock the same products', async () => {
    await Promise.all([setStock(productA, 1_000), setStock(productB, 1_000)]);
    const buyers = customers.slice(10, 30);
    const placeBoth = async (customer: number) => {
      await setLineQuantity(customer, productB, 1);
      await setLineQuantity(customer, productA, 1);
      return checkout(customer, { ...cardCheckout, paymentMethod: 'cod' });
    };
    const pending = await Promise.all(buyers.slice(0, 10).map(placeBoth));

    const statuses = statusesOf(
      await Promise.allSettled([
        ...pending.map((order, index) => cancelOrder(buyers[index]!, order.id)),
        ...buyers.slice(10).map(placeBoth),
      ]),
    );

    expect(statuses.every((status) => status === 200)).toBe(true);
    expect(await stockOf(productA)).toBe(1_000 - 10);
    expect(await stockOf(productB)).toBe(1_000 - 10);
  });

  it('places one order when the same cart is submitted twice at once', async () => {
    await setStock(productA, 100);
    const customer = customers[10]!;
    await setLineQuantity(customer, productA, 1);
    const ordersBefore = await orderCountOf(customer);

    const statuses = statusesOf(
      await Promise.allSettled([
        checkout(customer, cardCheckout),
        checkout(customer, cardCheckout),
      ]),
    );

    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect(await orderCountOf(customer)).toBe(ordersBefore + 1);
  });

  it('refuses the sixth checkout attempt within a minute', async () => {
    const customer = customers[11]!;
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt++) {
      statuses.push(...statusesOf(await Promise.allSettled([checkout(customer, cardCheckout)])));
    }
    expect(statuses.at(-1)).toBe(429);
  });
});

describe('cart under concurrency', () => {
  it('keeps every unit added by concurrent requests', async () => {
    await setStock(productB, 100);
    const customer = customers[12]!;
    await cart.clear(customer);

    await Promise.all(Array.from({ length: 5 }, () => cart.addItem(customer, productB, 1)));

    expect((await readCart(customer)).get(productB)).toBe(5);
  });

  it('leaves the quantity unchanged when an addition exceeds the stock', async () => {
    await setStock(productB, 3);
    const customer = customers[13]!;
    await cart.clear(customer);
    await cart.addItem(customer, productB, 2);

    await expect(cart.addItem(customer, productB, 2)).rejects.toMatchObject({ status: 409 });

    expect((await readCart(customer)).get(productB)).toBe(2);
  });
});
