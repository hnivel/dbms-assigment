import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/db/pool.js';
import * as products from '../../src/modules/products/products.service.js';
import { redis } from '../../src/redis/client.js';

let categoryId: number;

beforeAll(async () => {
  await redis.connect();
  categoryId = (await pool.query<{ id: number }>('SELECT id FROM categories ORDER BY id LIMIT 1'))
    .rows[0]!.id;
});

afterAll(async () => {
  await Promise.all([pool.end(), redis.close()]);
});

const newProduct = () =>
  products.createProduct({
    categoryId,
    name: `Integration Test Product ${Date.now()}`,
    description: '',
    price: 250_000,
    stock: 7,
    isActive: true,
  });

describe('admin product management', () => {
  it('creates a product together with its stock', async () => {
    const product = await newProduct();
    expect(product.stock).toBe(7);
    expect(product.isActive).toBe(true);
  });

  it('shows an edited price on the cached product page', async () => {
    const product = await newProduct();
    await products.getDetail(product.id);
    expect((await products.getDetail(product.id)).cache).toBe('HIT');

    await products.updateProduct(product.id, { price: 199_000 });

    const { product: detail, cache } = await products.getDetail(product.id);
    expect(cache).toBe('MISS');
    expect(detail.price).toBe(199_000);
  });

  it('sets the stock and refuses negative values at the database', async () => {
    const product = await newProduct();
    expect((await products.updateStock(product.id, 42)).stock).toBe(42);
    await expect(products.updateStock(product.id, -1)).rejects.toMatchObject({ code: '23514' });
  });

  it('deletes an unsold product but refuses one that appears in orders', async () => {
    const product = await newProduct();
    await products.deleteProduct(product.id);
    await expect(products.getAdminProduct(product.id)).rejects.toMatchObject({ status: 404 });

    const sold = await pool.query<{ product_id: number }>(
      'SELECT product_id FROM order_items LIMIT 1',
    );
    await expect(products.deleteProduct(sold.rows[0]!.product_id)).rejects.toMatchObject({
      code: '23001',
    });
  });
});
