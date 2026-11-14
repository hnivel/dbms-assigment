import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type {
  BestSeller,
  Category,
  Paginated,
  ProductDetail,
  ProductSearchQuery,
  ProductSummary,
} from '@bk-mart/shared';
import { api, ApiError } from '@/lib/api-client';

function toQueryString(query: ProductSearchQuery) {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.categoryId !== undefined) params.set('categoryId', String(query.categoryId));
  if (query.minPrice !== undefined) params.set('minPrice', String(query.minPrice));
  if (query.maxPrice !== undefined) params.set('maxPrice', String(query.maxPrice));
  if (query.inStock) params.set('inStock', 'true');
  params.set('sort', query.sort);
  params.set('page', String(query.page));
  params.set('pageSize', String(query.pageSize));
  return params.toString();
}

/** Keeps showing the previous page of results while the next one loads. */
export function useProductSearch(query: ProductSearchQuery) {
  return useQuery({
    queryKey: ['products', query],
    queryFn: () => api.get<Paginated<ProductSummary>>(`/products?${toQueryString(query)}`),
    placeholderData: keepPreviousData,
  });
}

export function useProduct(id: number) {
  return useQuery({
    queryKey: ['product', id],
    queryFn: () => api.get<ProductDetail>(`/products/${id}`),
    // A missing product will not appear on a retry.
    retry: (failures, error) =>
      !(error instanceof ApiError && error.status === 404) && failures < 1,
  });
}

export function useCategories() {
  return useQuery({
    queryKey: ['categories', 'all'],
    queryFn: () => api.get<Paginated<Category>>('/categories?pageSize=100'),
    staleTime: 5 * 60 * 1000,
  });
}

export const BEST_SELLERS_LIMIT = 10;

/** The ranking moves with every order, so it is fetched again on each visit instead of kept fresh. */
export function useBestSellers() {
  return useQuery({
    queryKey: ['bestsellers', BEST_SELLERS_LIMIT],
    queryFn: () => api.get<BestSeller[]>(`/bestsellers?limit=${BEST_SELLERS_LIMIT}`),
  });
}
