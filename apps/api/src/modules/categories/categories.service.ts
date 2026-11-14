import type {
  Category,
  CreateCategoryInput,
  Paginated,
  PaginationQuery,
  UpdateCategoryInput,
} from '@bk-mart/shared';
import type pg from 'pg';
import { withRetriedTransaction } from '../../db/transaction.js';
import { conflict, notFound } from '../../lib/errors.js';
import { invalidateProductCache } from '../products/products.service.js';
import * as repository from './categories.repository.js';

export async function list(query: PaginationQuery): Promise<Paginated<Category>> {
  const { items, total } = await repository.listCategories(query);
  return { items, total, page: query.page, pageSize: query.pageSize };
}

export async function get(id: number): Promise<Category> {
  const category = await repository.findCategoryById(id);
  if (!category) throw notFound('Category not found');
  return category;
}

/**
 * Categories nest one level deep: a parent must be top-level and a category with subcategories
 * cannot get a parent. Serializable makes two admins who nest each other's categories at the
 * same moment conflict instead of both passing these checks.
 */
async function assertParentAllowed(id: number | null, parentId: number, client: pg.PoolClient) {
  if (parentId === id) throw conflict('A category cannot be its own parent');
  const parent = await repository.findCategoryById(parentId, client);
  if (!parent) throw notFound('Parent category not found');
  if (parent.parentId !== null) throw conflict('Categories can only be nested one level deep');
  if (id !== null && (await repository.hasSubcategories(id, client))) {
    throw conflict('A category with subcategories cannot get a parent');
  }
}

export async function create(input: CreateCategoryInput): Promise<Category> {
  const { result } = await withRetriedTransaction(async (client) => {
    if (input.parentId !== null) await assertParentAllowed(null, input.parentId, client);
    return repository.insertCategory(input, client);
  }, 'serializable');
  return result;
}

export async function update(id: number, input: UpdateCategoryInput): Promise<Category> {
  const { result } = await withRetriedTransaction(async (client) => {
    if (input.parentId != null) await assertParentAllowed(id, input.parentId, client);
    const category = await repository.updateCategory(id, input, client);
    if (!category) throw notFound('Category not found');
    return category;
  }, 'serializable');
  // Product pages and search results show the category name.
  if (input.name !== undefined) {
    await invalidateProductCache(...(await repository.findProductIdsInCategory(id)));
  }
  return result;
}

export async function remove(id: number): Promise<void> {
  if (!(await repository.deleteCategory(id))) throw notFound('Category not found');
}
