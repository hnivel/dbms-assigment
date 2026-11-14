import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateFlashSaleInput, FlashSale, OrderDetail } from '@bk-mart/shared';
import { api } from '@/lib/api-client';

export const flashSalesKey = ['flash-sales', 'active'] as const;

/** Sales running right now. Polled, because other buyers take units while the page is open. */
export function useActiveFlashSales() {
  return useQuery({
    queryKey: flashSalesKey,
    queryFn: () => api.get<FlashSale[]>('/flash-sales/active'),
    refetchInterval: 5000,
  });
}

/** Buys one unit at the sale price; the API records it as a paid order. */
export function useBuyFlashSale() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: flashSalesKey });
  return useMutation({
    mutationFn: (saleId: number) => api.post<OrderDetail>(`/flash-sales/${saleId}/buy`),
    onSuccess: (order) => {
      queryClient.setQueryData(['order', order.id], order);
      for (const key of [['orders'], ['products'], ['product'], ['bestsellers']]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
      return refresh();
    },
    // A 409 means the last unit just went or the sale ended, so show what is left.
    onError: refresh,
  });
}

export function useCreateFlashSale() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateFlashSaleInput) => api.post<FlashSale>('/admin/flash-sales', input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: flashSalesKey }),
  });
}
