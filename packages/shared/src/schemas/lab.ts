import { z } from 'zod';
import { flashSaleBuyModeSchema } from './flash-sale.js';

export const isolationLevelSchema = z.enum(['read-committed', 'repeatable-read', 'serializable']);
export type IsolationLevel = z.infer<typeof isolationLevelSchema>;

export const rowLockSchema = z.enum(['for-update', 'nowait', 'skip-locked']);
export type RowLock = z.infer<typeof rowLockSchema>;

export const flashSaleRaceSchema = z.object({
  mode: flashSaleBuyModeSchema,
  buyers: z.number().int().min(2).max(200).default(100),
  units: z.number().int().min(1).max(100).default(20),
});
export type FlashSaleRaceInput = z.infer<typeof flashSaleRaceSchema>;

export interface FlashSaleRaceResult {
  mode: FlashSaleRaceInput['mode'];
  buyers: number;
  units: number;
  sold: number;
  soldOut: number;
  busy: number;
  failed: number;
  oversold: number;
  retries: number;
  milliseconds: number;
}

export const flashSaleOvercommitSchema = z.object({
  isolationLevel: isolationLevelSchema,
  admins: z.number().int().min(2).max(10).default(5),
});
export type FlashSaleOvercommitInput = z.infer<typeof flashSaleOvercommitSchema>;

export interface FlashSaleOvercommitResult {
  isolationLevel: IsolationLevel;
  admins: number;
  stock: number;
  quantityPerSale: number;
  created: number;
  unitsOnSale: number;
  overcommitted: number;
  retries: number;
  milliseconds: number;
}

export const orderPickersSchema = z.object({
  lock: rowLockSchema,
  workers: z.number().int().min(2).max(20).default(5),
});
export type OrderPickersInput = z.infer<typeof orderPickersSchema>;

export interface OrderPickersResult {
  lock: RowLock;
  workers: number;
  claimed: number;
  emptyHanded: number;
  busy: number;
  milliseconds: number;
}
