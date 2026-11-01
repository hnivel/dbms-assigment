import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { AdminOrderQuery, AdminOrderSummary, OrderDetail, Paginated } from '@bk-mart/shared';
import { api, ApiError } from '@/lib/api-client';

export const adminOrdersKey = ['admin', 'orders'] as const;
export const adminOrderKey = (id: number) => ['admin', 'order', id] as const;

function toQueryString(query: AdminOrderQuery) {
  const params = new URLSearchParams();
  if (query.status) params.set('status', query.status);
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  params.set('page', String(query.page));
  params.set('pageSize', String(query.pageSize));
  return params.toString();
}

export function useAdminOrders(query: AdminOrderQuery, { enabled = true } = {}) {
  return useQuery({
    queryKey: [...adminOrdersKey, query],
    queryFn: () => api.get<Paginated<AdminOrderSummary>>(`/admin/orders?${toQueryString(query)}`),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useAdminOrder(id: number) {
  return useQuery({
    queryKey: adminOrderKey(id),
    queryFn: () => api.get<OrderDetail>(`/admin/orders/${id}`),
    retry: (failures, error) =>
      !(error instanceof ApiError && error.status === 404) && failures < 1,
  });
}
