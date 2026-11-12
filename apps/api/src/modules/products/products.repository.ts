import type {
  AdminProduct,
  CreateProductInput,
  ProductDetail,
  ProductSearchQuery,
  ProductSort,
  ProductSummary,
  UpdateProductInput,
} from '@bk-mart/shared';
import { pool, readPool, type Queryable } from '../../db/pool.js';

interface ProductSummaryRow {
  id: number;
  name: string;
  price: number;
  category_id: number;
  category_name: string;
  stock: number;
  average_rating: number | null;
  review_count: number;
}

interface ProductSearchRow extends ProductSummaryRow {
  total: number;
}

interface ProductDetailRow extends ProductSummaryRow {
  description: string;
  created_at: Date;
}

const ORDER_BY: Record<ProductSort, string> = {
  price_asc: 'p.price ASC, p.id',
  price_desc: 'p.price DESC, p.id',
  newest: 'p.created_at DESC, p.id DESC',
  rating: 'average_rating DESC NULLS LAST, review_count DESC, p.id',
};

const toSummary = (row: ProductSummaryRow): ProductSummary => ({
  id: row.id,
  name: row.name,
  price: row.price,
  categoryId: row.category_id,
  categoryName: row.category_name,
  stock: row.stock,
  averageRating: row.average_rating,
  reviewCount: row.review_count,
});

const escapeLikePattern = (text: string) => text.replace(/[\\%_]/g, (match) => `\\${match}`);

/**
 * Only the filters that are present become conditions, so the planner sees a plain
 * predicate it can serve from the trigram and (category_id, price) indexes.
 */
function buildSearchFilter(query: ProductSearchQuery) {
  const conditions = ['p.is_active'];
  const values: unknown[] = [];
  const bind = (value: unknown) => {
    values.push(value);
    return `$${values.length}`;
  };

  if (query.q) conditions.push(`p.name ILIKE ${bind(`%${escapeLikePattern(query.q)}%`)}`);
  if (query.categoryId !== undefined) conditions.push(`p.category_id = ${bind(query.categoryId)}`);
  if (query.minPrice !== undefined) conditions.push(`p.price >= ${bind(query.minPrice)}`);
  if (query.maxPrice !== undefined) conditions.push(`p.price <= ${bind(query.maxPrice)}`);
  if (query.inStock) conditions.push('i.stock > 0');

  return { where: conditions.join(' AND '), values, bind };
}

export async function searchProducts(query: ProductSearchQuery, db: Queryable = readPool) {
  const { where, values, bind } = buildSearchFilter(query);
  const limit = bind(query.pageSize);
  const offset = bind((query.page - 1) * query.pageSize);

  const { rows } = await db.query<ProductSearchRow>(
    `SELECT p.id, p.name, p.price, p.category_id, c.name AS category_name, i.stock,
            r.average_rating, COALESCE(r.review_count, 0) AS review_count,
            count(*) OVER () AS total
     FROM products p
     JOIN categories c ON c.id = p.category_id
     JOIN inventory i ON i.product_id = p.id
     LEFT JOIN (
         SELECT product_id, round(avg(rating), 2) AS average_rating, count(*)::int AS review_count
         FROM reviews
         GROUP BY product_id
     ) r ON r.product_id = p.id
     WHERE ${where}
     ORDER BY ${ORDER_BY[query.sort]}
     LIMIT ${limit} OFFSET ${offset}`,
    values,
  );
  if (rows.length > 0 || query.page === 1) {
    return { items: rows.map(toSummary), total: rows[0]?.total ?? 0 };
  }

  // Past the last page the window count has no row to ride on, so count separately.
  const count = buildSearchFilter(query);
  const { rows: totals } = await db.query<{ total: number }>(
    `SELECT count(*)::int AS total
     FROM products p JOIN inventory i ON i.product_id = p.id
     WHERE ${count.where}`,
    count.values,
  );
  return { items: [], total: totals[0]!.total };
}

export async function findProductDetail(
  id: number,
  db: Queryable = pool,
): Promise<Omit<ProductDetail, 'rank'> | null> {
  const { rows } = await db.query<ProductDetailRow>(
    `SELECT p.id, p.name, p.description, p.price, p.created_at,
            p.category_id, c.name AS category_name, i.stock,
            (SELECT round(avg(rating), 2) FROM reviews WHERE product_id = p.id) AS average_rating,
            (SELECT count(*)::int FROM reviews WHERE product_id = p.id) AS review_count
     FROM products p
     JOIN categories c ON c.id = p.category_id
     JOIN inventory i ON i.product_id = p.id
     WHERE p.id = $1 AND p.is_active`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    ...toSummary(row),
    description: row.description,
    createdAt: row.created_at.toISOString(),
  };
}

export interface PurchasableProduct {
  id: number;
  name: string;
  price: number;
  stock: number;
  isActive: boolean;
}

export async function findPurchasableProducts(
  ids: number[],
  db: Queryable = pool,
): Promise<PurchasableProduct[]> {
  if (ids.length === 0) return [];
  const { rows } = await db.query<{
    id: number;
    name: string;
    price: number;
    stock: number;
    is_active: boolean;
  }>(
    `SELECT p.id, p.name, p.price, i.stock, p.is_active
     FROM products p
     JOIN inventory i ON i.product_id = p.id
     WHERE p.id = ANY($1::bigint[])`,
    [ids],
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    price: row.price,
    stock: row.stock,
    isActive: row.is_active,
  }));
}

interface AdminProductRow {
  id: number;
  category_id: number;
  name: string;
  description: string;
  price: number;
  stock: number;
  is_active: boolean;
}

const toAdminProduct = (row: AdminProductRow): AdminProduct => ({
  id: row.id,
  categoryId: row.category_id,
  name: row.name,
  description: row.description,
  price: row.price,
  stock: row.stock,
  isActive: row.is_active,
});

const ADMIN_PRODUCT_COLUMNS = `p.id, p.category_id, p.name, p.description, p.price, i.stock, p.is_active`;

export async function findAdminProduct(id: number, db: Queryable = pool) {
  const { rows } = await db.query<AdminProductRow>(
    `SELECT ${ADMIN_PRODUCT_COLUMNS}
     FROM products p JOIN inventory i ON i.product_id = p.id
     WHERE p.id = $1`,
    [id],
  );
  return rows[0] ? toAdminProduct(rows[0]) : null;
}

export async function insertProduct(input: CreateProductInput, db: Queryable) {
  const { rows } = await db.query<{ id: number }>(
    `INSERT INTO products (category_id, name, description, price, is_active)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [input.categoryId, input.name, input.description, input.price, input.isActive],
  );
  const id = rows[0]!.id;
  await db.query('INSERT INTO inventory (product_id, stock) VALUES ($1, $2)', [id, input.stock]);
  return id;
}

export async function updateProduct(id: number, input: UpdateProductInput, db: Queryable = pool) {
  const { rowCount } = await db.query(
    `UPDATE products
     SET category_id = COALESCE($2, category_id),
         name = COALESCE($3, name),
         description = COALESCE($4, description),
         price = COALESCE($5, price),
         is_active = COALESCE($6, is_active)
     WHERE id = $1`,
    [
      id,
      input.categoryId ?? null,
      input.name ?? null,
      input.description ?? null,
      input.price ?? null,
      input.isActive ?? null,
    ],
  );
  return rowCount === 1;
}

export async function deleteProduct(id: number, db: Queryable = pool) {
  const { rowCount } = await db.query('DELETE FROM products WHERE id = $1', [id]);
  return rowCount === 1;
}

export async function setStock(productId: number, stock: number, db: Queryable = pool) {
  const { rowCount } = await db.query(
    'UPDATE inventory SET stock = $2, updated_at = now() WHERE product_id = $1',
    [productId, stock],
  );
  return rowCount === 1;
}
