import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { prepareProduct } from '../../src/modules/lab/demo-data.js';
import { redis } from '../../src/redis/client.js';

const app = createApp();
let productId: number;

beforeAll(async () => {
  productId = await prepareProduct(1);
  // A client that is not connected rejects every command, as it does while Redis is down.
  expect(redis.isReady).toBe(false);
});

afterAll(async () => {
  await pool.end();
});

describe('while Redis is unavailable', () => {
  it('builds product pages from PostgreSQL', async () => {
    const response = await request(app).get(`/api/products/${productId}`);
    expect(response.status).toBe(200);
    expect(response.headers['x-cache']).toBe('MISS');
    expect(response.body).toMatchObject({ id: productId, rank: null });
  });

  it('serves search and best sellers from PostgreSQL', async () => {
    const search = await request(app).get('/api/products?pageSize=5');
    expect(search.status).toBe(200);
    expect(search.body.items.length).toBeGreaterThan(0);

    const bestSellers = await request(app).get('/api/bestsellers?limit=5');
    expect(bestSellers.status).toBe(200);
    const unitsSold = bestSellers.body.map((entry: { unitsSold: number }) => entry.unitsSold);
    expect(unitsSold).toEqual([...unitsSold].sort((a, b) => b - a));
  });

  it('refuses to sign in and keeps signed-in pages closed', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@bkmart.local', password: randomBytes(12).toString('hex') });
    expect(login.status).toBe(503);
    expect((await request(app).get('/api/cart')).status).toBe(401);
  });

  it('reports Redis as down in the health check', async () => {
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(503);
  });
});
