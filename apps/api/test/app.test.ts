import request from 'supertest';
import { describe, expect, it } from 'vitest';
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
