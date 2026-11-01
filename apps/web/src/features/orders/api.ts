import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { OrderDetail, OrderSummary, Paginated } from '@bk-mart/shared';
import { api, ApiError } from '@/lib/api-client';

export const ORDERS_PAGE_SIZE = 10;

export const ordersKey = ['orders'] as const;
export const orderKey = (id: number) => ['order', id] as const;

export function useOrders(page: number) {
  return useQuery({
    queryKey: [...ordersKey, { page }],
    queryFn: () =>
      api.get<Paginated<OrderSummary>>(`/orders?page=${page}&pageSize=${ORDERS_PAGE_SIZE}`),
    placeholderData: keepPreviousData,
  });
}

export function useOrder(id: number) {
  return useQuery({
    queryKey: orderKey(id),
    queryFn: () => api.get<OrderDetail>(`/orders/${id}`),
    // Someone else's order is a 404 too, and neither appears on a retry.
    retry: (failures, error) =>
      !(error instanceof ApiError && error.status === 404) && failures < 1,
  });
}
