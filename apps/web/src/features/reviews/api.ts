import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateReviewInput, Paginated, Review, UpdateReviewInput } from '@bk-mart/shared';
import { api } from '@/lib/api-client';

export const REVIEWS_PAGE_SIZE = 5;

export function useProductReviews(productId: number, page: number) {
  return useQuery({
    queryKey: ['reviews', productId, { page }],
    queryFn: () =>
      api.get<Paginated<Review>>(
        `/products/${productId}/reviews?page=${page}&pageSize=${REVIEWS_PAGE_SIZE}`,
      ),
    placeholderData: keepPreviousData,
  });
}

/** A review changes the product's average rating, so the product and its listings refetch too. */
function useRefreshAfterReviewChange(productId: number) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['reviews', productId] }),
      queryClient.invalidateQueries({ queryKey: ['product', productId] }),
      queryClient.invalidateQueries({ queryKey: ['products'] }),
    ]); 
}

export function useCreateReview(productId: number) {
  const refresh = useRefreshAfterReviewChange(productId);
  return useMutation({
    mutationFn: (input: CreateReviewInput) =>
      api.post<Review>(`/products/${productId}/reviews`, input),
    onSuccess: refresh,
  });
}

export function useUpdateReview(productId: number) {
  const refresh = useRefreshAfterReviewChange(productId);
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateReviewInput & { id: number }) =>
      api.patch<Review>(`/reviews/${id}`, input),
    onSuccess: refresh,
  });
}

export function useDeleteReview(productId: number) {
  const refresh = useRefreshAfterReviewChange(productId);
  return useMutation({
    mutationFn: (id: number) => api.delete<void>(`/reviews/${id}`),
    onSuccess: refresh,
  });
}
