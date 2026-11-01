import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CheckoutInput, OrderDetail, OrderSummary, Paginated } from '@bk-mart/shared';
import { cartKey, emptyCart } from '@/features/cart/api';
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

/** Stock, ratings and best sellers all move when an order is placed or cancelled. */
function useRefreshAfterStockChange() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ordersKey }),
      queryClient.invalidateQueries({ queryKey: ['products'] }),
      queryClient.invalidateQueries({ queryKey: ['product'] }),
      queryClient.invalidateQueries({ queryKey: ['bestsellers'] }),
    ]);
}

export function usePlaceOrder() {
  const queryClient = useQueryClient();
  const refresh = useRefreshAfterStockChange();
  return useMutation({
    mutationFn: (input: CheckoutInput) => api.post<OrderDetail>('/orders', input),
    onSuccess: (order) => {
      // The API empties the cart in the same request.
      queryClient.setQueryData(cartKey, emptyCart);
      queryClient.setQueryData(orderKey(order.id), order);
      // Not awaited: the order page can open while listings refetch in the background.
      void refresh();
    },
    // A 409 means stock changed since the cart was loaded, so show the current cart.
    onError: () => queryClient.invalidateQueries({ queryKey: cartKey }),
  });
}

export function useCancelOrder(id: number) {
  const queryClient = useQueryClient();
  const refresh = useRefreshAfterStockChange();
  return useMutation({
    mutationFn: () => api.post<OrderDetail>(`/orders/${id}/cancel`),
    onSuccess: (order) => {
      queryClient.setQueryData(orderKey(id), order);
      // The cancelled items are back in stock.
      void refresh();
    },
    // A 409 means the status moved on (e.g. the shop marked it paid), so show the current one.
    onError: () => queryClient.invalidateQueries({ queryKey: orderKey(id) }),
  });
}
