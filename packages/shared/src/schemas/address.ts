import { z } from 'zod';

export const addressSchema = z.object({
  id: z.number().int(),
  line: z.string(),
  city: z.string(),
  phone: z.string(),
  isDefault: z.boolean(),
});
export type Address = z.infer<typeof addressSchema>;

export type ShippingAddress = Pick<Address, 'line' | 'city' | 'phone'>;

const addressFields = {
  line: z.string().trim().min(1).max(200),
  city: z.string().trim().min(1).max(100),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ]{8,20}$/, 'Phone must contain 8 to 20 digits'),
};

export const createAddressSchema = z.object({
  ...addressFields,
  isDefault: z.boolean().default(false),
});
export type CreateAddressInput = z.infer<typeof createAddressSchema>;

/** A default address is replaced by choosing another one, so `isDefault` only accepts true. */
export const updateAddressSchema = z
  .object({ ...addressFields, isDefault: z.literal(true) })
  .partial()
  .refine((input) => Object.keys(input).length > 0, { message: 'Nothing to update' });
export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;
