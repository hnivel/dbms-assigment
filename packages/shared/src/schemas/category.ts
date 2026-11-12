import { z } from 'zod';

export const categorySchema = z.object({
  id: z.number().int(),
  name: z.string(),
  parentId: z.number().int().nullable(),
});
export type Category = z.infer<typeof categorySchema>;

const categoryFields = {
  name: z.string().trim().min(1).max(100),
  parentId: z.number().int().positive().nullable(),
};

export const createCategorySchema = z.object({
  ...categoryFields,
  parentId: categoryFields.parentId.default(null),
});
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

export const updateCategorySchema = z
  .object(categoryFields)
  .partial()
  .refine((input) => Object.keys(input).length > 0, { message: 'Nothing to update' });
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
