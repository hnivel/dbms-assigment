import { Router } from 'express';
import {
  adminOrderQuerySchema,
  checkoutSchema,
  idParamSchema,
  paginationQuerySchema,
  updateOrderStatusSchema,
} from '@bk-mart/shared';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './orders.controller.js';

export const ordersRouter = Router();
export const adminOrdersRouter = Router();

ordersRouter.use(requireAuth);
ordersRouter.post('/', validate('body', checkoutSchema), controller.checkout);
ordersRouter.get('/', validate('query', paginationQuerySchema), controller.list);
ordersRouter.get('/:id', validate('params', idParamSchema), controller.get);
ordersRouter.post('/:id/cancel', validate('params', idParamSchema), controller.cancel);

adminOrdersRouter.use(requireRole('admin'));
adminOrdersRouter.get('/', validate('query', adminOrderQuerySchema), controller.listAll);
adminOrdersRouter.get('/:id', validate('params', idParamSchema), controller.getAny);
adminOrdersRouter.patch(
  '/:id/status',
  validate('params', idParamSchema),
  validate('body', updateOrderStatusSchema),
  controller.updateStatus,
);
