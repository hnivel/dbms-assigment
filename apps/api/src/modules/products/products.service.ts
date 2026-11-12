import { createHash } from 'node:crypto';
import type {
  AdminProduct,
  CreateProductInput,
  Paginated,
  ProductDetail,
  ProductSearchQuery,
  ProductSummary,
  UpdateProductInput,
} from '@bk-mart/shared';
import { withTransaction } from '../../db/transaction.js';
import { cached, invalidate, type CacheStatus } from '../../lib/cache.js';
import { notFound } from '../../lib/errors.js';
import { redisKeys, ttlSeconds } from '../../redis/keys.js';
import { readRank } from '../bestsellers/bestsellers.store.js';
import * as repository from './products.repository.js';

// Keys are sorted so the same filters in any order share one cache entry.
function hashSearchQuery(query: ProductSearchQuery): string {
  const canonical = JSON.stringify(Object.entries(query).sort(([a], [b]) => a.localeCompare(b)));
  return createHash('sha1').update(canonical).digest('hex');
}

export async function search(
  query: ProductSearchQuery,
): Promise<{ result: Paginated<ProductSummary>; cache: CacheStatus }> {
  const { value, status } = await cached(
    redisKeys.productSearch(hashSearchQuery(query)),
    ttlSeconds.productSearch,
    async () => {
      const { items, total } = await repository.searchProducts(query);
      return { items, total, page: query.page, pageSize: query.pageSize };
    },
  );
  return { result: value!, cache: status };
}

export async function getDetail(
  id: number,
): Promise<{ product: ProductDetail; cache: CacheStatus }> {
  const { value, status } = await cached(
    redisKeys.productDetail(id),
    ttlSeconds.productDetail,
    () => repository.findProductDetail(id),
  );
  if (!value) throw notFound('Product not found');
  // The rank changes with every order, so it is never cached with the page.
  const rank = await readRank(id).catch(() => null);
  return { product: { ...value, rank }, cache: status };
}

/** Call after any write that changes what a product page shows (product, stock, reviews). */
export const invalidateProductCache = (productId: number) =>
  invalidate(redisKeys.productDetail(productId));

export async function getAdminProduct(id: number): Promise<AdminProduct> {
  const product = await repository.findAdminProduct(id);
  if (!product) throw notFound('Product not found');
  return product;
}

export async function createProduct(input: CreateProductInput): Promise<AdminProduct> {
  const id = await withTransaction((client) => repository.insertProduct(input, client));
  return getAdminProduct(id);
}

export async function updateProduct(id: number, input: UpdateProductInput): Promise<AdminProduct> {
  if (!(await repository.updateProduct(id, input))) throw notFound('Product not found');
  await invalidateProductCache(id);
  return getAdminProduct(id);
}

export async function deleteProduct(id: number): Promise<void> {
  if (!(await repository.deleteProduct(id))) throw notFound('Product not found');
  await invalidateProductCache(id);
}

export async function updateStock(id: number, stock: number): Promise<AdminProduct> {
  if (!(await repository.setStock(id, stock))) throw notFound('Product not found');
  await invalidateProductCache(id);
  return getAdminProduct(id);
}
