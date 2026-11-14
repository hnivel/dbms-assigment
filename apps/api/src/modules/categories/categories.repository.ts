import type {
  Category,
  CreateCategoryInput,
  PaginationQuery,
  UpdateCategoryInput,
} from '@bk-mart/shared';
import { pool, type Queryable } from '../../db/pool.js';

interface CategoryRow {
  id: number;
  name: string;
  parent_id: number | null;
}

const toCategory = (row: CategoryRow): Category => ({
  id: row.id,
  name: row.name,
  parentId: row.parent_id,
});

export async function listCategories({ page, pageSize }: PaginationQuery, db: Queryable = pool) {
  const offset = (page - 1) * pageSize;
  const [items, count] = await Promise.all([
    db.query<CategoryRow>(
      'SELECT id, name, parent_id FROM categories ORDER BY name LIMIT $1 OFFSET $2',
      [pageSize, offset],
    ),
    db.query<{ total: number }>('SELECT count(*)::int AS total FROM categories'),
  ]);
  return { items: items.rows.map(toCategory), total: count.rows[0]!.total };
}

export async function findCategoryById(id: number, db: Queryable = pool) {
  const { rows } = await db.query<CategoryRow>(
    'SELECT id, name, parent_id FROM categories WHERE id = $1',
    [id],
  );
  return rows[0] ? toCategory(rows[0]) : null;
}

export async function insertCategory(input: CreateCategoryInput, db: Queryable = pool) {
  const { rows } = await db.query<CategoryRow>(
    'INSERT INTO categories (name, parent_id) VALUES ($1, $2) RETURNING id, name, parent_id',
    [input.name, input.parentId],
  );
  return toCategory(rows[0]!);
}

export async function updateCategory(id: number, input: UpdateCategoryInput, db: Queryable = pool) {
  const { rows } = await db.query<CategoryRow>(
    `UPDATE categories
     SET name = COALESCE($2, name),
         parent_id = CASE WHEN $3::boolean THEN $4 ELSE parent_id END
     WHERE id = $1
     RETURNING id, name, parent_id`,
    [id, input.name ?? null, input.parentId !== undefined, input.parentId ?? null],
  );
  return rows[0] ? toCategory(rows[0]) : null;
}

export async function deleteCategory(id: number, db: Queryable = pool) {
  const { rowCount } = await db.query('DELETE FROM categories WHERE id = $1', [id]);
  return rowCount === 1;
}

export async function findProductIdsInCategory(id: number, db: Queryable = pool) {
  const { rows } = await db.query<{ id: number }>(
    'SELECT id FROM products WHERE category_id = $1',
    [id],
  );
  return rows.map((row) => row.id);
}

export async function hasSubcategories(id: number, db: Queryable = pool) {
  const { rowCount } = await db.query('SELECT 1 FROM categories WHERE parent_id = $1 LIMIT 1', [
    id,
  ]);
  return rowCount === 1;
}
