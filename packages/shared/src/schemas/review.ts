import { z } from 'zod';

const reviewFields = {
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().max(2_000),
};

export const createReviewSchema = z.object({
  ...reviewFields,
  body: reviewFields.body.default(''),
});
export type CreateReviewInput = z.infer<typeof createReviewSchema>;

export const updateReviewSchema = z
  .object(reviewFields)
  .partial()
  .refine((input) => Object.keys(input).length > 0, { message: 'Nothing to update' });
export type UpdateReviewInput = z.infer<typeof updateReviewSchema>;

export interface Review {
  id: number;
  productId: number;
  authorName: string;
  rating: number;
  body: string;
  createdAt: string;
}
