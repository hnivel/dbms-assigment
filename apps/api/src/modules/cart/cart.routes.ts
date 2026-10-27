import { Router } from 'express';
import { addCartItemSchema, productIdParamSchema, updateCartItemSchema } from '@bk-mart/shared';
import { requireAuth } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './cart.controller.js';

export const cartRouter = Router();

cartRouter.use(requireAuth);
cartRouter.get('/', controller.get);
cartRouter.delete('/', controller.clear);
cartRouter.post('/items', validate('body', addCartItemSchema), controller.addItem);
cartRouter.patch(
  '/items/:productId',
  validate('params', productIdParamSchema),
  validate('body', updateCartItemSchema),
  controller.updateItem,
);
cartRouter.delete(
  '/items/:productId',
  validate('params', productIdParamSchema),
  controller.removeItem,
);
