import type { Review } from '@bk-mart/shared';
import { pool, type Queryable } from '../../db/pool.js';

interface ReviewRow {
  id: number;
  product_id: number;
  author_name: string;
  rating: number;
  body: string;
  created_at: Date;
}

const toReview = (row: ReviewRow): Review => ({
  id: row.id,
  productId: row.product_id,
  authorName: row.author_name,
  rating: row.rating,
  body: row.body,
  createdAt: row.created_at.toISOString(),
});

export async function listProductReviews(
  productId: number,
  { page, pageSize }: { page: number; pageSize: number },
  db: Queryable = pool,
) {
  const { rows } = await db.query<ReviewRow & { total: number }>(
    `SELECT r.id, r.product_id, u.full_name AS author_name, r.rating, r.body, r.created_at,
            count(*) OVER () AS total
     FROM reviews r
     JOIN users u ON u.id = r.user_id
     WHERE r.product_id = $1
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT $2 OFFSET $3`,
    [productId, pageSize, (page - 1) * pageSize],
  );
  return { items: rows.map(toReview), total: rows[0]?.total ?? 0 };
}

export async function findReview(id: number, db: Queryable = pool) {
  const { rows } = await db.query<ReviewRow>(
    `SELECT r.id, r.product_id, u.full_name AS author_name, r.rating, r.body, r.created_at
     FROM reviews r JOIN users u ON u.id = r.user_id
     WHERE r.id = $1`,
    [id],
  );
  return rows[0] ? toReview(rows[0]) : null;
}

/** Inserts only if the product was delivered to this customer; returns null otherwise. */
export async function insertReviewForDeliveredProduct(
  review: { userId: number; productId: number; rating: number; body: string },
  db: Queryable = pool,
) {
  const { rows } = await db.query<{ id: number }>(
    `INSERT INTO reviews (user_id, product_id, rating, body)
     SELECT $1, $2, $3, $4
     WHERE EXISTS (
         SELECT 1
         FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         WHERE o.user_id = $1 AND oi.product_id = $2 AND o.status = 'delivered'
     )
     RETURNING id`,
    [review.userId, review.productId, review.rating, review.body],
  );
  return rows[0]?.id ?? null;
}

export async function updateOwnReview(
  id: number,
  userId: number,
  changes: { rating?: number; body?: string },
  db: Queryable = pool,
) {
  const { rows } = await db.query<{ product_id: number }>(
    `UPDATE reviews
     SET rating = COALESCE($3, rating), body = COALESCE($4, body)
     WHERE id = $1 AND user_id = $2
     RETURNING product_id`,
    [id, userId, changes.rating ?? null, changes.body ?? null],
  );
  return rows[0]?.product_id ?? null;
}

export async function deleteOwnReview(id: number, userId: number, db: Queryable = pool) {
  const { rows } = await db.query<{ product_id: number }>(
    'DELETE FROM reviews WHERE id = $1 AND user_id = $2 RETURNING product_id',
    [id, userId],
  );
  return rows[0]?.product_id ?? null;
}
