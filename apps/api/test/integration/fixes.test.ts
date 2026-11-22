import { randomBytes } from 'node:crypto';
import { createProductSchema, MAX_CART_LINE_QUANTITY, updateProductSchema } from '@bk-mart/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/db/pool.js';
import { cached, invalidate } from '../../src/lib/cache.js';
import { login, register } from '../../src/modules/auth/auth.service.js';
import * as cartStore from '../../src/modules/cart/cart.store.js';
import * as categories from '../../src/modules/categories/categories.service.js';
import * as flashSales from '../../src/modules/flash-sales/flash-sales.service.js';
import { ensureBuyers, prepareProduct } from '../../src/modules/lab/demo-data.js';
import * as orders from '../../src/modules/orders/orders.service.js';
import * as products from '../../src/modules/products/products.service.js';
import * as reviews from '../../src/modules/reviews/reviews.service.js';
import { redis } from '../../src/redis/client.js';
import { redisKeys } from '../../src/redis/keys.js';

const run = Date.now();
let buyer: number;
let productId: number;

beforeAll(async () => {
  await redis.connect();
  [buyer] = (await ensureBuyers(1, `fixes-${run}`)) as [number];
  productId = await prepareProduct(10);
});

afterAll(async () => {
  await Promise.all([pool.end(), redis.close()]);
});

const anyCategoryId = async () =>
  (await pool.query<{ id: number }>('SELECT id FROM categories ORDER BY id LIMIT 1')).rows[0]!.id;

/** Search reads from the streaming replica, which replays the primary's WAL within milliseconds. */
const waitForReplica = () => new Promise((resolve) => setTimeout(resolve, 200));

const runningSale = (quantity: number) => {
  const now = Date.now();
  return flashSales.create({
    productId,
    quantity,
    price: 1_000,
    startsAt: new Date(now - 1_000).toISOString(),
    endsAt: new Date(now + 60_000).toISOString(),
  });
};

describe('flash sale', () => {
  it('answers sold out when ordinary orders already took the stock', async () => {
    const sale = await runningSale(2);
    const { rows } = await pool.query<{ stock: number }>(
      'UPDATE inventory i SET stock = 0 FROM inventory old WHERE i.product_id = $1 AND old.product_id = i.product_id RETURNING old.stock',
      [productId],
    );
    try {
      for (const mode of ['postgres', 'redis'] as const) {
        await expect(flashSales.buy(sale.id, buyer, mode)).rejects.toMatchObject({
          status: 409,
          code: 'SOLD_OUT',
        });
      }
      expect(await redis.get(redisKeys.flashSaleStock(sale.id))).toBe('2');
    } finally {
      await pool.query('UPDATE inventory SET stock = $2 WHERE product_id = $1', [
        productId,
        rows[0]!.stock,
      ]);
    }
  });

  it.each(['redis', 'redis-watch'] as const)(
    'rebuilds a lost Redis counter from PostgreSQL in %s mode',
    async (mode) => {
      const sale = await runningSale(2);
      const key = redisKeys.flashSaleStock(sale.id);
      await redis.del(key);

      await flashSales.buy(sale.id, buyer, mode);

      expect(await redis.get(key)).toBe('1');
      expect(await redis.ttl(key)).toBeGreaterThan(0);
    },
  );

  it('creates no counter for a sale that is not running', async () => {
    const sale = await runningSale(2);
    const key = redisKeys.flashSaleStock(sale.id);
    await pool.query(
      "UPDATE flash_sales SET ends_at = now() - interval '1 second', starts_at = now() - interval '1 minute' WHERE id = $1",
      [sale.id],
    );
    await redis.del(key);

    await expect(flashSales.buy(sale.id, buyer, 'redis')).rejects.toMatchObject({
      code: 'SOLD_OUT',
    });
    expect(await redis.exists(key)).toBe(0);
  });
});

describe('cache-aside', () => {
  it('never serves a value loaded before an invalidation', async () => {
    const key = `cache:test:${run}`;
    let finishSlowLoad!: (value: string) => void;
    const slowRead = cached(
      key,
      60,
      () => new Promise<string>((resolve) => (finishSlowLoad = resolve)),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));

    await invalidate([key]);
    finishSlowLoad('old');
    await slowRead;

    const next = await cached(key, 60, async () => 'new');
    expect(next).toEqual({ value: 'new', status: 'MISS' });
    expect(await cached(key, 60, async () => 'unused')).toEqual({ value: 'new', status: 'HIT' });
  });
});

describe('login', () => {
  it('refuses a sixth attempt within the window, even with the right password', async () => {
    const email = `fixes-login-${run}@bkmart.local`;
    const password = randomBytes(12).toString('hex');
    await register({ email, password, fullName: 'Login' });

    for (let attempt = 0; attempt < 5; attempt++) {
      await expect(login({ email, password: `${password}x` }, '203.0.113.1')).rejects.toMatchObject(
        {
          status: 401,
        },
      );
    }
    await expect(login({ email, password }, '203.0.113.1')).rejects.toMatchObject({ status: 429 });
  });

  it('clears the count after a successful login', async () => {
    const email = `fixes-login-ok-${run}@bkmart.local`;
    const password = randomBytes(12).toString('hex');
    await register({ email, password, fullName: 'Login' });

    for (let round = 0; round < 3; round++) {
      for (let attempt = 0; attempt < 4; attempt++) {
        await expect(
          login({ email, password: `${password}x` }, '203.0.113.1'),
        ).rejects.toMatchObject({
          status: 401,
        });
      }
      await expect(login({ email, password }, '203.0.113.1')).resolves.toMatchObject({ email });
    }
  });
});

describe('category nesting', () => {
  const name = (label: string) => `fixes ${label} ${run}`;

  it('allows exactly one level of nesting', async () => {
    const top = await categories.create({ name: name('top'), parentId: null });
    const child = await categories.create({ name: name('child'), parentId: top.id });

    await expect(categories.update(top.id, { parentId: top.id })).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      categories.create({ name: name('grandchild'), parentId: child.id }),
    ).rejects.toMatchObject({ status: 409 });
    const other = await categories.create({ name: name('other'), parentId: null });
    await expect(categories.update(top.id, { parentId: other.id })).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      categories.create({ name: name('orphan'), parentId: 999_999_999 }),
    ).rejects.toMatchObject({ status: 404 });

    for (const id of [child.id, top.id, other.id]) await categories.remove(id);
  });

  it('lets only one of two admins nest two categories under each other', async () => {
    const a = await categories.create({ name: name('a'), parentId: null });
    const b = await categories.create({ name: name('b'), parentId: null });

    const outcomes = await Promise.allSettled([
      categories.update(a.id, { parentId: b.id }),
      categories.update(b.id, { parentId: a.id }),
    ]);

    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    const after = await Promise.all([categories.get(a.id), categories.get(b.id)]);
    expect(after.filter((category) => category.parentId !== null)).toHaveLength(1);
    for (const category of after.sort(
      (x, y) => Number(y.parentId !== null) - Number(x.parentId !== null),
    )) {
      await categories.remove(category.id);
    }
  });
});

describe('product writes', () => {
  const searchFor = (name: string) =>
    products.search({ q: name, sort: 'newest', page: 1, pageSize: 12, inStock: false });

  it('keeps the fields a partial update leaves out', async () => {
    const product = await products.createProduct(
      createProductSchema.parse({
        categoryId: await anyCategoryId(),
        name: `fixes partial ${run}`,
        description: 'Keep me',
        price: 10,
      }),
    );
    await products.updateProduct(product.id, { isActive: false });

    const updated = await products.updateProduct(
      product.id,
      updateProductSchema.parse({ price: 123 }),
    );
    expect(updated).toMatchObject({ description: 'Keep me', isActive: false, price: 123 });
  });

  it('drops a deactivated product from cached search results at once', async () => {
    const name = `fixes search ${run}`;
    const product = await products.createProduct(
      createProductSchema.parse({ categoryId: await anyCategoryId(), name, price: 10, stock: 3 }),
    );
    await waitForReplica();
    expect((await searchFor(name)).result.items.map(({ id }) => id)).toEqual([product.id]);
    expect((await searchFor(name)).cache).toBe('HIT');

    await products.updateProduct(product.id, { isActive: false });
    await waitForReplica();
    const after = await searchFor(name);
    expect(after.cache).toBe('MISS');
    expect(after.result.items).toEqual([]);
  });

  it('reports the real total on a page past the last one', async () => {
    const firstPage = await products.search({
      sort: 'newest',
      page: 1,
      pageSize: 12,
      inStock: false,
    });
    const pastLast = await products.search({
      sort: 'newest',
      page: 100_000,
      pageSize: 12,
      inStock: false,
    });
    expect(pastLast.result.items).toEqual([]);
    expect(pastLast.result.total).toBe(firstPage.result.total);
  });

  it('answers 404 for an unknown category', async () => {
    await expect(
      products.createProduct(
        createProductSchema.parse({ categoryId: 999_999_999, name: 'x', price: 1 }),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('answers 404 for a review of an unknown product', async () => {
    await expect(reviews.create(buyer, 999_999_999, { rating: 5, body: '' })).rejects.toMatchObject(
      {
        status: 404,
      },
    );
  });
});

describe('login attempts', () => {
  it('lock one client address without locking the owner elsewhere', async () => {
    const email = `fixes-login-ip-${run}@bkmart.local`;
    const password = randomBytes(12).toString('hex');
    await register({ email, password, fullName: 'Login' });

    for (let attempt = 0; attempt < 6; attempt++) {
      await login({ email, password: `${password}x` }, '198.51.100.7').catch(() => null);
    }
    await expect(login({ email, password }, '198.51.100.7')).rejects.toMatchObject({ status: 429 });
    await expect(login({ email, password }, '203.0.113.99')).resolves.toMatchObject({ email });
  });
});

describe('orders and flash sales', () => {
  it('does not sell a flash sale of a deactivated product', async () => {
    const sale = await runningSale(2);
    await pool.query('UPDATE products SET is_active = false WHERE id = $1', [productId]);
    try {
      for (const mode of ['postgres', 'redis'] as const) {
        await expect(flashSales.buy(sale.id, buyer, mode)).rejects.toMatchObject({
          code: 'SOLD_OUT',
        });
      }
    } finally {
      await pool.query('UPDATE products SET is_active = true WHERE id = $1', [productId]);
    }
  });

  it('puts a cancelled flash-sale order back on sale, in PostgreSQL and in Redis', async () => {
    const sale = await runningSale(1);
    const order = await flashSales.buy(sale.id, buyer, 'redis');
    await expect(flashSales.buy(sale.id, buyer, 'redis')).rejects.toMatchObject({
      code: 'SOLD_OUT',
    });

    await orders.updateOrderStatus(order.id, 'cancelled');

    const { rows } = await pool.query<{ remaining: number }>(
      'SELECT remaining FROM flash_sales WHERE id = $1',
      [sale.id],
    );
    expect(rows[0]!.remaining).toBe(1);
    expect(await redis.get(redisKeys.flashSaleStock(sale.id))).toBe('1');
    await expect(flashSales.buy(sale.id, buyer, 'redis')).resolves.toMatchObject({
      status: 'paid',
    });
  });

  it('brings the Redis counter down when the PostgreSQL mode sells a unit', async () => {
    const sale = await runningSale(2);
    await flashSales.buy(sale.id, buyer, 'postgres');

    expect(await redis.get(redisKeys.flashSaleStock(sale.id))).toBe('1');
  });

  it('gives back a unit the Redis gate took for a purchase that never committed', async () => {
    const sale = await runningSale(3);
    await redis.decr(redisKeys.flashSaleStock(sale.id));
    await flashSales.buy(sale.id, buyer, 'redis');
    await flashSales.buy(sale.id, buyer, 'redis');

    await expect(flashSales.buy(sale.id, buyer, 'redis')).resolves.toMatchObject({
      status: 'paid',
    });
  });

  it('keeps cart units added while a checkout was running', async () => {
    const { rows } = await pool.query<{ id: number }>(
      'SELECT id FROM products WHERE is_active AND id <> $1 ORDER BY id LIMIT 1',
      [productId],
    );
    const otherProduct = rows[0]!.id;
    await cartStore.setLineQuantity(buyer, productId, 3);
    await cartStore.setLineQuantity(buyer, otherProduct, 2);

    await cartStore.removeOrderedLines(buyer, new Map([[productId, 1]]));

    const cart = await cartStore.readCart(buyer);
    expect(cart.get(productId)).toBe(2);
    expect(cart.get(otherProduct)).toBe(2);
    await cartStore.removeOrderedLines(buyer, new Map([[productId, 2]]));
    expect((await cartStore.readCart(buyer)).has(productId)).toBe(false);
    await cartStore.clearCart(buyer);
  });

  it('refuses a cart line above the per-order maximum at checkout', async () => {
    const [customer] = (await ensureBuyers(1, `fixes-max-${run}`)) as [number];
    await cartStore.setLineQuantity(customer, productId, MAX_CART_LINE_QUANTITY + 1);
    await expect(
      orders.checkout(customer, {
        addressId: null,
        paymentMethod: 'cod',
        simulatePaymentFailure: false,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await cartStore.clearCart(customer);
  });
});

describe('test isolation', () => {
  it('runs against a dedicated PostgreSQL database and Redis database, never the shop data', async () => {
    const { rows } = await pool.query<{ name: string }>('SELECT current_database() AS name');
    const client = await redis.sendCommand<string>(['CLIENT', 'INFO']);

    expect(rows[0]!.name).toMatch(/_test$/);
    expect(client).toMatch(/ db=1 /);
  });
});
