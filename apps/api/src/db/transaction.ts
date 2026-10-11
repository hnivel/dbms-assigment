import type pg from 'pg';
import { pool } from './pool.js';

/**
 * Runs `work` inside one transaction on a dedicated client: COMMIT if it resolves,
 * ROLLBACK if it throws. Pass the client to every repository call that must be atomic.
 */
export async function withTransaction<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
