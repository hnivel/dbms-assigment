import { z } from 'zod';
import type { ShippingAddress } from './address.js';

export const orderStatusSchema = z.enum(['pending', 'paid', 'shipped', 'delivered', 'cancelled']);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

export const paymentMethodSchema = z.enum(['card', 'cod']);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const checkoutSchema = z.object({
  addressId: z.number().int().positive().nullable().default(null),
  paymentMethod: paymentMethodSchema.default('card'),
  /** Demo switch: the simulated card payment is declined. Ignored in production. */
  simulatePaymentFailure: z.boolean().default(false),
});
export type CheckoutInput = z.infer<typeof checkoutSchema>;

export interface OrderItem {
  productId: number;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface OrderSummary {
  id: number;
  status: OrderStatus;
  total: number;
  itemCount: number;
  createdAt: string;
}

export interface OrderDetail extends OrderSummary {
  addressId: number | null;
  /** The address as it was at checkout; later edits or deletion of the address do not change it. */
  shippingAddress: ShippingAddress | null;
  items: OrderItem[];
  payment: { method: string; status: string; amount: number; paidAt: string | null } | null;
}

export const adminOrderQuerySchema = z.object({
  status: orderStatusSchema.optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type AdminOrderQuery = z.infer<typeof adminOrderQuerySchema>;

export interface AdminOrderSummary extends OrderSummary {
  customerEmail: string;
}

export const updateOrderStatusSchema = z.object({ status: orderStatusSchema });
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
