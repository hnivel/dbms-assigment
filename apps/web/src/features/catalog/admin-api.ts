import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  AdminProduct,
  Category,
  CreateCategoryInput,
  CreateProductInput,
  UpdateCategoryInput,
  UpdateProductInput,
} from '@bk-mart/shared';
import { api, ApiError } from '@/lib/api-client';

export const adminProductKey = (id: number) => ['admin', 'product', id] as const;

/** Search results, product pages, the ranking and the cart all show product data. */
function invalidateCatalog(queryClient: QueryClient) {
  for (const key of [['products'], ['product'], ['bestsellers'], ['cart']]) {
    void queryClient.invalidateQueries({ queryKey: key });
  }
}

const invalidateCategories = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ queryKey: ['categories'] });

export function useCreateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCategoryInput) => api.post<Category>('/admin/categories', input),
    onSuccess: () => invalidateCategories(queryClient),
  });
}

export function useUpdateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: UpdateCategoryInput }) =>
      api.patch<Category>(`/admin/categories/${id}`, input),
    onSuccess: () => {
      // Products show the name of their category.
      invalidateCatalog(queryClient);
      return invalidateCategories(queryClient);
    },
  });
}

export function useDeleteCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.delete<void>(`/admin/categories/${id}`),
    onSuccess: () => invalidateCategories(queryClient),
  });
}

/** Unlike the shop's product page, this also returns products that are not active. */
export function useAdminProduct(id: number, { enabled = true } = {}) {
  return useQuery({
    queryKey: adminProductKey(id),
    queryFn: () => api.get<AdminProduct>(`/admin/products/${id}`),
    enabled,
    retry: (failures, error) =>
      !(error instanceof ApiError && error.status === 404) && failures < 1,
  });
}

function useSaveProduct<TInput>(mutationFn: (input: TInput) => Promise<AdminProduct>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (product) => {
      queryClient.setQueryData(adminProductKey(product.id), product);
      invalidateCatalog(queryClient);
    },
  });
}

export function useCreateProduct() {
  return useSaveProduct((input: CreateProductInput) =>
    api.post<AdminProduct>('/admin/products', input),
  );
}

export function useUpdateProduct(id: number) {
  return useSaveProduct((input: UpdateProductInput) =>
    api.patch<AdminProduct>(`/admin/products/${id}`, input),
  );
}

export function useUpdateStock(id: number) {
  return useSaveProduct((stock: number) =>
    api.put<AdminProduct>(`/admin/products/${id}/stock`, { stock }),
  );
}

export function useDeleteProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.delete<void>(`/admin/products/${id}`),
    onSuccess: (_result, id) => {
      queryClient.removeQueries({ queryKey: adminProductKey(id) });
      invalidateCatalog(queryClient);
    },
  });
}
