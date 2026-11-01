import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Cart } from '@bk-mart/shared';
import { useCurrentUser } from '@/features/auth/api';
import { api } from '@/lib/api-client';

export const cartKey = ['cart'] as const;

export const emptyCart: Cart = { items: [], itemCount: 0, total: 0 };

/** Guests have no cart, so nothing is fetched until the session check finds a user. */
export function useCart() {
  const { data: user } = useCurrentUser();
  return useQuery({
    queryKey: cartKey,
    queryFn: () => api.get<Cart>('/cart'),
    enabled: !!user,
  });
}

/** Every cart write answers with the whole cart, which replaces the cached one. */
function useCartMutation<TVariables>(mutationFn: (variables: TVariables) => Promise<Cart>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (cart) => queryClient.setQueryData(cartKey, cart),
    // A 409 or 404 means stock or the cart changed elsewhere, so show the current state.
    onError: () => queryClient.invalidateQueries({ queryKey: cartKey }),
  });
}

export function useAddToCart() {
  return useCartMutation((item: { productId: number; quantity: number }) =>
    api.post<Cart>('/cart/items', item),
  );
}

export function useUpdateCartItem() {
  return useCartMutation(({ productId, quantity }: { productId: number; quantity: number }) =>
    api.patch<Cart>(`/cart/items/${productId}`, { quantity }),
  );
}

export function useRemoveCartItem() {
  return useCartMutation((productId: number) => api.delete<Cart>(`/cart/items/${productId}`));
}

export function useClearCart() {
  return useCartMutation<void>(async () => {
    await api.delete<void>('/cart');
    return emptyCart;
  });
}
