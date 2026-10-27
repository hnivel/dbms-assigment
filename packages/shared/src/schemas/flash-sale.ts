import { z } from 'zod';

export const createFlashSaleSchema = z
  .object({
    productId: z.number().int().positive(),
    quantity: z.number().int().min(1).max(10_000),
    price: z.number().nonnegative(),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
  })
  .refine(({ startsAt, endsAt }) => Date.parse(endsAt) > Date.parse(startsAt), {
    message: 'endsAt must be after startsAt',
    path: ['endsAt'],
  });
export type CreateFlashSaleInput = z.infer<typeof createFlashSaleSchema>;

/** `naive` exists only to demonstrate overselling and is refused in production. */
export const flashSaleBuyModeSchema = z.enum(['postgres', 'redis', 'naive']);
export type FlashSaleBuyMode = z.infer<typeof flashSaleBuyModeSchema>;

export const flashSaleBuyQuerySchema = z.object({
  mode: flashSaleBuyModeSchema.default('postgres'),
});
export type FlashSaleBuyQuery = z.infer<typeof flashSaleBuyQuerySchema>;

export interface FlashSale {
  id: number;
  productId: number;
  productName: string;
  quantity: number;
  remaining: number;
  price: number;
  startsAt: string;
  endsAt: string;
}
