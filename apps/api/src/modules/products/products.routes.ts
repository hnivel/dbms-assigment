import { Router } from 'express';
import {
  createProductSchema,
  idParamSchema,
  productSearchQuerySchema,
  updateProductSchema,
  updateStockSchema,
} from '@bk-mart/shared';
import { requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './products.controller.js';

export const productsRouter = Router();
export const adminProductsRouter = Router();

productsRouter.get('/', validate('query', productSearchQuerySchema), controller.search);
productsRouter.get('/:id', validate('params', idParamSchema), controller.getDetail);

adminProductsRouter.use(requireRole('admin'));
adminProductsRouter.post('/', validate('body', createProductSchema), controller.createProduct);
adminProductsRouter.get('/:id', validate('params', idParamSchema), controller.getAdminProduct);
adminProductsRouter.patch(
  '/:id',
  validate('params', idParamSchema),
  validate('body', updateProductSchema),
  controller.updateProduct,
);
adminProductsRouter.delete('/:id', validate('params', idParamSchema), controller.deleteProduct);
adminProductsRouter.put(
  '/:id/stock',
  validate('params', idParamSchema),
  validate('body', updateStockSchema),
  controller.updateStock,
);
