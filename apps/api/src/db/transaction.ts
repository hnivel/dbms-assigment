import type pg from 'pg';
import type { IsolationLevel, RowLock } from '@bk-mart/shared';
import { pool } from './pool.js';

const PG_SERIALIZATION_FAILURE = '40001';
const PG_LOCK_NOT_AVAILABLE = '55P03';
const MAX_SERIALIZATION_RETRIES = 100;

const ISOLATION_SQL: Record<IsolationLevel, string> = {
  'read-committed': 'READ COMMITTED',
  'repeatable-read': 'REPEATABLE READ',
  serializable: 'SERIALIZABLE',
};

export const ROW_LOCK_SQL: Record<RowLock, string> = {
  'for-update': 'FOR UPDATE',
  nowait: 'FOR UPDATE NOWAIT',
  'skip-locked': 'FOR UPDATE SKIP LOCKED',
};

/**
 * Runs `work` inside one transaction on a dedicated client: COMMIT if it resolves,
 * ROLLBACK if it throws. Pass the client to every repository call that must be atomic.
 */
export async function withTransaction<T>(
  work: (client: pg.PoolClient) => Promise<T>,
  isolationLevel: IsolationLevel = 'read-committed',
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query(`BEGIN ISOLATION LEVEL ${ISOLATION_SQL[isolationLevel]}`);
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

export const isSerializationFailure = (error: unknown) =>
  (error as { code?: string }).code === PG_SERIALIZATION_FAILURE;

/** Raised by NOWAIT when the row is already locked. */
export const isLockNotAvailable = (error: unknown) =>
  (error as { code?: string }).code === PG_LOCK_NOT_AVAILABLE;

/**
 * Repeatable Read and Serializable abort a transaction that would break isolation (40001);
 * the documented answer is to run the whole transaction again on a fresh snapshot.
 */
export async function withRetriedTransaction<T>(
  work: (client: pg.PoolClient) => Promise<T>,
  isolationLevel: IsolationLevel,
): Promise<{ result: T; retries: number }> {
  for (let retries = 0; ; retries++) {
    try {
      return { result: await withTransaction(work, isolationLevel), retries };
    } catch (error) {
      if (!isSerializationFailure(error) || retries === MAX_SERIALIZATION_RETRIES) throw error;
    }
  }
}
