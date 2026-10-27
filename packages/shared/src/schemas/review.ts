import { z } from 'zod';

export const createReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().max(2_000).default(''),
});
export type CreateReviewInput = z.infer<typeof createReviewSchema>;

export const updateReviewSchema = createReviewSchema.partial();
export type UpdateReviewInput = z.infer<typeof updateReviewSchema>;

export interface Review {
  id: number;
  productId: number;
  authorName: string;
  rating: number;
  body: string;
  createdAt: string;
}
