import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Address, CreateAddressInput, UpdateAddressInput } from '@bk-mart/shared';
import { api } from '@/lib/api-client';

export const addressesKey = ['addresses'] as const;

/** The customer's address book, default address first. */
export function useAddresses() {
  return useQuery({
    queryKey: addressesKey,
    queryFn: () => api.get<Address[]>('/addresses'),
  });
}

// Any change can move the default flag to another address, so the whole list is read again.
function useAddressMutation<TInput, TResult>(mutationFn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: addressesKey }),
  });
}

export function useCreateAddress() {
  return useAddressMutation((input: CreateAddressInput) => api.post<Address>('/addresses', input));
}

export function useUpdateAddress() {
  return useAddressMutation(({ id, input }: { id: number; input: UpdateAddressInput }) =>
    api.patch<Address>(`/addresses/${id}`, input),
  );
}

export function useDeleteAddress() {
  return useAddressMutation((id: number) => api.delete<void>(`/addresses/${id}`));
}
