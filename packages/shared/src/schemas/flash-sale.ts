import { z } from 'zod';

export const createFlashSaleSchema = z
  .object({
    productId: z.number().int().positive(),
    quantity: z.number().int().min(1).max(10_000),
    price: z.number().nonnegative().max(1_000_000_000).multipleOf(0.01),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
  })
  .refine(({ startsAt, endsAt }) => Date.parse(endsAt) > Date.parse(startsAt), {
    message: 'endsAt must be after startsAt',
    path: ['endsAt'],
  });
export type CreateFlashSaleInput = z.infer<typeof createFlashSaleSchema>;

/**
 * `postgres` and `redis` are the shop's real modes; the others run the same read-then-write
 * purchase under one isolation level or lock option for the concurrency lab.
 * `naive` (Read Committed) oversells and is refused in production.
 */
export const flashSaleBuyModeSchema = z.enum([
  'postgres',
  'redis',
  'naive',
  'repeatable-read',
  'serializable',
  'for-update',
  'nowait',
  'redis-watch',
]);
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
