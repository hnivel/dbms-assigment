import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { updateCategorySchema, updateProductSchema, updateReviewSchema } from '@bk-mart/shared';
import { createApp } from '../src/app.js';

const app = createApp();

describe('API without database access', () => {
  it('answers unknown routes with a 404 error body', async () => {
    const response = await request(app).get('/api/does-not-exist');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('rejects an invalid category id before reaching the database', async () => {
    const response = await request(app).get('/api/categories/not-a-number');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
  });

  it('requires a session for the current user', async () => {
    const response = await request(app).get('/api/auth/me');
    expect(response.status).toBe(401);
  });

  it('requires a session for the address book', async () => {
    const response = await request(app).get('/api/addresses');
    expect(response.status).toBe(401);
  });
});

describe('request bodies', () => {
  it('answers malformed JSON with 400', async () => {
    const response = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    expect(response.status).toBe(400);
  });

  it('answers an oversized body with 413', async () => {
    const response = await request(app)
      .post('/api/auth/register')
      .send({ fullName: 'x'.repeat(200_000) });
    expect(response.status).toBe(413);
  });
});

describe('partial updates', () => {
  it('leave out the fields the request does not send', () => {
    expect(updateProductSchema.parse({ price: 100 })).toEqual({ price: 100 });
    expect(updateReviewSchema.parse({ rating: 4 })).toEqual({ rating: 4 });
    expect(updateCategorySchema.parse({ name: 'Audio' })).toEqual({ name: 'Audio' });
  });

  it('refuse an empty update', () => {
    for (const schema of [updateProductSchema, updateReviewSchema, updateCategorySchema]) {
      expect(schema.safeParse({}).success).toBe(false);
    }
  });

  it('refuse prices with more than two decimals', () => {
    expect(updateProductSchema.safeParse({ price: 0.004 }).success).toBe(false);
  });
});
