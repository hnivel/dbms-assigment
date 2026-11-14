import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CategoryRevenue, DailyRevenue, TopCustomer, TopProduct } from '@bk-mart/shared';
import { api } from '@/lib/api-client';

/** ISO dates (YYYY-MM-DD). The API falls back to the last 30 days for whatever is left out. */
export interface StatsRange {
  from?: string;
  to?: string;
}

export interface RevenueStats {
  /** The range the API actually used, with its defaults filled in. */
  from: string;
  to: string;
  perDay: DailyRevenue[];
  perCategory: CategoryRevenue[];
}

export const TOP_LIMIT = 10;

function toQueryString({ from, to }: StatsRange, limit?: number) {
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (limit) params.set('limit', String(limit));
  return params.toString();
}

function useStats<T>(name: string, range: StatsRange, enabled: boolean, limit?: number) {
  return useQuery({
    queryKey: ['admin', 'stats', name, range],
    queryFn: () => api.get<T>(`/admin/stats/${name}?${toQueryString(range, limit)}`),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export const useRevenueStats = (range: StatsRange, enabled = true) =>
  useStats<RevenueStats>('revenue', range, enabled);

export const useTopProducts = (range: StatsRange, enabled = true) =>
  useStats<TopProduct[]>('top-products', range, enabled, TOP_LIMIT);

/** Customers who spent more than the average customer of the period. */
export const useTopCustomers = (range: StatsRange, enabled = true) =>
  useStats<TopCustomer[]>('top-customers', range, enabled, TOP_LIMIT);

/** Recomputes the Redis ranking from the orders in PostgreSQL. */
export function useRebuildBestSellers() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<{ products: number }>('/admin/bestsellers/rebuild'),
    onSuccess: () => {
      for (const key of [['bestsellers'], ['product']]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
  });
}
