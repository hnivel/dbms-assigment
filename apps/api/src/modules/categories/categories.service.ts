import type {
  Category,
  CreateCategoryInput,
  Paginated,
  PaginationQuery,
  UpdateCategoryInput,
} from '@bk-mart/shared';
import { notFound } from '../../lib/errors.js';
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

export const create = (input: CreateCategoryInput): Promise<Category> =>
  repository.insertCategory(input);

export async function update(id: number, input: UpdateCategoryInput): Promise<Category> {
  const category = await repository.updateCategory(id, input);
  if (!category) throw notFound('Category not found');
  return category;
}

export async function remove(id: number): Promise<void> {
  if (!(await repository.deleteCategory(id))) throw notFound('Category not found');
}
