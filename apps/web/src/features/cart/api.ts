import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Cart } from '@bk-mart/shared';
import { api } from '@/lib/api-client';

export const cartKey = ['cart'] as const;

export function useAddToCart() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (item: { productId: number; quantity: number }) =>
      api.post<Cart>('/cart/items', item),
    onSuccess: (cart) => queryClient.setQueryData(cartKey, cart),
  });
}
