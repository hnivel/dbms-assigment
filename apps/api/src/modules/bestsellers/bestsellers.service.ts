import type { BestSeller } from '@bk-mart/shared';
import { pool } from '../../db/pool.js';
import { findPurchasableProducts } from '../products/products.repository.js';
import { logger } from '../../lib/logger.js';
import { readTopProducts, replaceRanking, type UnitsSold } from './bestsellers.store.js';

/** The system-of-record version of the ranking; cancelled orders do not count. */
async function sumUnitsSold(limit?: number): Promise<UnitsSold[]> {
  const { rows } = await pool.query<{ product_id: number; units_sold: number }>(
    `SELECT oi.product_id, sum(oi.quantity)::int AS units_sold
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     WHERE o.status <> 'cancelled'
     GROUP BY oi.product_id
     ORDER BY units_sold DESC, oi.product_id
     LIMIT $1`,
    [limit ?? null],
  );
  return rows.map((row) => ({ productId: row.product_id, quantity: row.units_sold }));
}

export async function topProducts(limit: number): Promise<BestSeller[]> {
  const ranking = await readTopProducts(limit).catch((error: unknown) => {
    logger.warn({ err: error }, 'best-seller ranking unavailable, reading it from PostgreSQL');
    return sumUnitsSold(limit);
  });
  const products = new Map(
    (await findPurchasableProducts(ranking.map((entry) => entry.productId))).map((product) => [
      product.id,
      product,
    ]),
  );
  return ranking.flatMap(({ productId, quantity }) => {
    const product = products.get(productId);
    if (!product?.isActive) return [];
    const { name, price, stock } = product;
    return [{ productId, name, price, stock, unitsSold: quantity }];
  });
}

/** Rebuilds the derived ranking from the system of record. */
export async function rebuild(): Promise<{ products: number }> {
  const lines = await sumUnitsSold();
  await replaceRanking(lines);
  return { products: lines.length };
}
