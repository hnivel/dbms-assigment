import { createHash } from 'node:crypto';
import type { Paginated, ProductDetail, ProductSearchQuery, ProductSummary } from '@bk-mart/shared';
import { cached, invalidate, type CacheStatus } from '../../lib/cache.js';
import { notFound } from '../../lib/errors.js';
import { redisKeys, ttlSeconds } from '../../redis/keys.js';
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
  return { product: value, cache: status };
}

/** Call after any write that changes what a product page shows (product, stock, reviews). */
export const invalidateProductCache = (productId: number) =>
  invalidate(redisKeys.productDetail(productId));
