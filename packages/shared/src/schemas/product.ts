import { z } from 'zod';

export const productSortSchema = z.enum(['price_asc', 'price_desc', 'newest', 'rating']);
export type ProductSort = z.infer<typeof productSortSchema>;

const optionalPrice = z.coerce.number().nonnegative().optional();

export const productSearchQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    categoryId: z.coerce.number().int().positive().optional(),
    minPrice: optionalPrice,
    maxPrice: optionalPrice,
    inStock: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .default(false),
    sort: productSortSchema.default('newest'),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(48).default(12),
  })
  .refine(
    ({ minPrice, maxPrice }) =>
      minPrice === undefined || maxPrice === undefined || minPrice <= maxPrice,
    { message: 'minPrice must not exceed maxPrice', path: ['minPrice'] },
  );
export type ProductSearchQuery = z.infer<typeof productSearchQuerySchema>;

export const productSummarySchema = z.object({
  id: z.number().int(),
  name: z.string(),
  price: z.number(),
  categoryId: z.number().int(),
  categoryName: z.string(),
  stock: z.number().int(),
  averageRating: z.number().nullable(),
  reviewCount: z.number().int(),
});
export type ProductSummary = z.infer<typeof productSummarySchema>;

export const productDetailSchema = productSummarySchema.extend({
  description: z.string(),
  createdAt: z.string(),
  /** Position in the best-seller ranking; null when unsold or while Redis is unavailable. */
  rank: z.number().int().nullable(),
});
export type ProductDetail = z.infer<typeof productDetailSchema>;

export const bestSellersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
export type BestSellersQuery = z.infer<typeof bestSellersQuerySchema>;

export interface BestSeller {
  productId: number;
  name: string;
  price: number;
  stock: number;
  unitsSold: number;
}

// Defaults belong to the create schema only: in a partial update a default would overwrite
// every field the request leaves out.
const productFields = {
  categoryId: z.number().int().positive(),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5_000),
  price: z.number().nonnegative().max(1_000_000_000).multipleOf(0.01),
  isActive: z.boolean(),
};

export const createProductSchema = z.object({
  ...productFields,
  description: productFields.description.default(''),
  stock: z.number().int().min(0).default(0),
  isActive: productFields.isActive.default(true),
});
export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = z
  .object(productFields)
  .partial()
  .refine((input) => Object.keys(input).length > 0, { message: 'Nothing to update' });
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const updateStockSchema = z.object({ stock: z.number().int().min(0) });
export type UpdateStockInput = z.infer<typeof updateStockSchema>;

export interface AdminProduct {
  id: number;
  categoryId: number;
  name: string;
  description: string;
  price: number;
  stock: number;
  isActive: boolean;
}
