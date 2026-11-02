import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureBuyers } from '../../src/modules/lab/demo-data.js';
import { pool } from '../../src/db/pool.js';
import { setLineQuantity } from '../../src/modules/cart/cart.store.js';
import { checkout } from '../../src/modules/orders/orders.service.js';
import * as products from '../../src/modules/products/products.service.js';
import * as reviews from '../../src/modules/reviews/reviews.service.js';
import { redis } from '../../src/redis/client.js';

let productId: number;
let buyer: number;
let stranger: number;

beforeAll(async () => {
  await redis.connect();
  const categoryId = (
    await pool.query<{ id: number }>('SELECT id FROM categories ORDER BY id LIMIT 1')
  ).rows[0]!.id;
  productId = (
    await products.createProduct({
      categoryId,
      name: `Review Test Product ${Date.now()}`,
      description: '',
      price: 100_000,
      stock: 10,
      isActive: true,
    })
  ).id;
  [buyer, stranger] = (await ensureBuyers(2, `review-${Date.now()}`)) as [number, number];
});

afterAll(async () => {
  await Promise.all([pool.end(), redis.close()]);
});

describe('reviews', () => {
  it('only lets a customer review a product delivered to them', async () => {
    await expect(reviews.create(buyer, productId, { rating: 5, body: '' })).rejects.toMatchObject({
      status: 403,
    });

    await setLineQuantity(buyer, productId, 1);
    const order = await checkout(buyer, {
      addressId: null,
      paymentMethod: 'cod',
      simulatePaymentFailure: false,
    });
    await pool.query("UPDATE orders SET status = 'delivered' WHERE id = $1", [order.id]);

    const review = await reviews.create(buyer, productId, { rating: 4, body: 'Works well.' });
    expect(review.rating).toBe(4);
    expect((await products.getDetail(productId)).product.averageRating).toBe(4);

    await expect(reviews.create(buyer, productId, { rating: 5, body: '' })).rejects.toMatchObject({
      code: '23505',
    });
  });

  it('lets only the author edit or delete a review', async () => {
    const [review] = (await reviews.listForProduct(productId, { page: 1, pageSize: 10 })).items;

    await expect(reviews.update(stranger, review!.id, { rating: 1 })).rejects.toMatchObject({
      status: 404,
    });
    expect((await reviews.update(buyer, review!.id, { rating: 2 })).rating).toBe(2);
    expect((await products.getDetail(productId)).product.averageRating).toBe(2);

    await reviews.remove(buyer, review!.id);
    expect((await reviews.listForProduct(productId, { page: 1, pageSize: 10 })).total).toBe(0);
  });
});
