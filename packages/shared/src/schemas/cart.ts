import { z } from 'zod';

export const MAX_CART_LINE_QUANTITY = 99;

const quantitySchema = z.number().int().min(1).max(MAX_CART_LINE_QUANTITY);

export const addCartItemSchema = z.object({
  productId: z.number().int().positive(),
  quantity: quantitySchema.default(1),
});
export type AddCartItemInput = z.infer<typeof addCartItemSchema>;

export const updateCartItemSchema = z.object({
  quantity: quantitySchema,
});
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;

export const productIdParamSchema = z.object({
  productId: z.coerce.number().int().positive(),
});
export type ProductIdParam = z.infer<typeof productIdParamSchema>;

export interface CartLine {
  productId: number;
  name: string;
  price: number;
  quantity: number;
  stock: number;
  /** False when the product was deactivated or its stock dropped below the quantity. */
  available: boolean;
  lineTotal: number;
}

export interface Cart {
  items: CartLine[];
  itemCount: number;
  /** Sum of the available lines only. */
  total: number;
}
