import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { pool } from '../src/db/pool.js';

/** Creates (or reuses) customer accounts that cannot log in: their hash matches no password. */
export async function ensureBuyers(count: number, emailPrefix: string): Promise<number[]> {
  const emails = Array.from(
    { length: count },
    (_, index) => `${emailPrefix}-${index + 1}@bkmart.local`,
  );
  const unusableHash = await argon2.hash(randomBytes(32));
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO users (email, password_hash, full_name)
     SELECT email, $2, 'Demo buyer'
     FROM unnest($1::text[]) AS email
     ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
     RETURNING id`,
    [emails, unusableHash],
  );
  return rows.map((row) => row.id);
}

/** An active product guaranteed to have at least `minimumStock` units. */
export async function prepareProduct(minimumStock: number): Promise<number> {
  const { rows } = await pool.query<{ id: number }>(
    `UPDATE inventory SET stock = GREATEST(stock, $1), updated_at = now()
     WHERE product_id = (
         SELECT p.id FROM products p JOIN inventory i ON i.product_id = p.id
         WHERE p.is_active ORDER BY i.stock DESC, p.id LIMIT 1
     )
     RETURNING product_id AS id`,
    [minimumStock],
  );
  if (!rows[0]) throw new Error('No active product found; run pnpm db:seed first');
  return rows[0].id;
}
