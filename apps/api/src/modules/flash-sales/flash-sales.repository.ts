import type { CreateFlashSaleInput, FlashSale, RowLock } from '@bk-mart/shared';
import { pool, type Queryable } from '../../db/pool.js';
import { ROW_LOCK_SQL } from '../../db/transaction.js';

interface FlashSaleRow {
  id: number;
  product_id: number;
  product_name: string;
  quantity: number;
  remaining: number;
  price: number;
  starts_at: Date;
  ends_at: Date;
}

const SELECT_SALE = `
  SELECT f.id, f.product_id, p.name AS product_name, f.quantity, f.remaining, f.price,
         f.starts_at, f.ends_at
  FROM flash_sales f
  JOIN products p ON p.id = f.product_id`;

const toFlashSale = (row: FlashSaleRow): FlashSale => ({
  id: row.id,
  productId: row.product_id,
  productName: row.product_name,
  quantity: row.quantity,
  remaining: row.remaining,
  price: row.price,
  startsAt: row.starts_at.toISOString(),
  endsAt: row.ends_at.toISOString(),
});

export async function insertFlashSale(input: CreateFlashSaleInput, db: Queryable = pool) {
  const { rows } = await db.query<{ id: number }>(
    `INSERT INTO flash_sales (product_id, quantity, remaining, price, starts_at, ends_at)
     VALUES ($1, $2, $2, $3, $4, $5)
     RETURNING id`,
    [input.productId, input.quantity, input.price, input.startsAt, input.endsAt],
  );
  return rows[0]!.id;
}

export async function findFlashSale(id: number, db: Queryable = pool) {
  const { rows } = await db.query<FlashSaleRow>(`${SELECT_SALE} WHERE f.id = $1`, [id]);
  return rows[0] ? toFlashSale(rows[0]) : null;
}

export async function listActiveFlashSales(db: Queryable = pool) {
  const { rows } = await db.query<FlashSaleRow>(
    `${SELECT_SALE}
     WHERE now() BETWEEN f.starts_at AND f.ends_at AND p.is_active
     ORDER BY f.ends_at`,
  );
  return rows.map(toFlashSale);
}

/** Units still promised to sales of this product whose time window overlaps the given one. */
export async function sumUnsoldOverlappingSaleUnits(
  sale: { productId: number; startsAt: string; endsAt: string },
  db: Queryable,
) {
  const { rows } = await db.query<{ units: number }>(
    `SELECT coalesce(sum(remaining), 0)::int AS units FROM flash_sales
     WHERE product_id = $1 AND starts_at < $3 AND ends_at > $2`,
    [sale.productId, sale.startsAt, sale.endsAt],
  );
  return rows[0]!.units;
}

export async function findProductStock(productId: number, db: Queryable = pool) {
  const { rows } = await db.query<{ stock: number }>(
    `SELECT i.stock FROM inventory i JOIN products p ON p.id = i.product_id
     WHERE i.product_id = $1 AND p.is_active`,
    [productId],
  );
  return rows[0]?.stock ?? null;
}

/**
 * Takes one unit in a single statement: the row lock taken by UPDATE makes concurrent
 * buyers wait, and each one re-checks `remaining > 0` against the committed value.
 */
export async function claimUnit(saleId: number, db: Queryable) {
  const { rows } = await db.query<{ product_id: number; price: number; remaining: number }>(
    `UPDATE flash_sales SET remaining = remaining - 1
     WHERE id = $1 AND remaining > 0 AND now() BETWEEN starts_at AND ends_at
       AND EXISTS (SELECT 1 FROM products p WHERE p.id = product_id AND p.is_active)
     RETURNING product_id, price, remaining`,
    [saleId],
  );
  const row = rows[0];
  return row ? { productId: row.product_id, price: row.price, remaining: row.remaining } : null;
}

export async function findRunningSaleCounter(saleId: number, db: Queryable = pool) {
  const { rows } = await db.query<{ remaining: number; ends_at: Date }>(
    `SELECT remaining, ends_at FROM flash_sales
     WHERE id = $1 AND now() BETWEEN starts_at AND ends_at
       AND EXISTS (SELECT 1 FROM products p WHERE p.id = product_id AND p.is_active)`,
    [saleId],
  );
  return rows[0] ? { remaining: rows[0].remaining, endsAt: rows[0].ends_at } : null;
}

export async function readRemaining(saleId: number, db: Queryable, lock?: RowLock) {
  const { rows } = await db.query<{ remaining: number; product_id: number; price: number }>(
    `SELECT remaining, product_id, price FROM flash_sales
     WHERE id = $1 AND now() BETWEEN starts_at AND ends_at
       AND EXISTS (SELECT 1 FROM products p WHERE p.id = product_id AND p.is_active)
     ${lock ? ROW_LOCK_SQL[lock] : ''}`,
    [saleId],
  );
  return rows[0] ?? null;
}

/** Writes an absolute value computed by the caller: the lost-update bug of the naive mode. */
export async function writeRemaining(saleId: number, remaining: number, db: Queryable) {
  await db.query('UPDATE flash_sales SET remaining = $2 WHERE id = $1', [saleId, remaining]);
}

export async function deleteFlashSales(ids: number[], db: Queryable = pool) {
  await db.query('DELETE FROM flash_sales WHERE id = ANY($1::bigint[])', [ids]);
}
