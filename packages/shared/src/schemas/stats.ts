import { z } from 'zod';

const isoDate = z.iso.date();

export const statsRangeQuerySchema = z
  .object({
    from: isoDate.optional(),
    to: isoDate.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(10),
  })
  .refine(({ from, to }) => !from || !to || from <= to, {
    message: 'from must not be after to',
    path: ['from'],
  });
export type StatsRangeQuery = z.infer<typeof statsRangeQuerySchema>;

export interface DailyRevenue {
  day: string;
  orders: number;
  revenue: number;
}

export interface CategoryRevenue {
  categoryId: number;
  categoryName: string;
  unitsSold: number;
  revenue: number;
}

export interface TopProduct {
  productId: number;
  name: string;
  unitsSold: number;
  revenue: number;
}

export interface TopCustomer {
  userId: number;
  fullName: string;
  email: string;
  orders: number;
  totalSpent: number;
}
