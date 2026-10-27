import { Router } from 'express';
import { checkoutSchema, idParamSchema, paginationQuerySchema } from '@bk-mart/shared';
import { requireAuth } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './orders.controller.js';

export const ordersRouter = Router();

ordersRouter.use(requireAuth);
ordersRouter.post('/', validate('body', checkoutSchema), controller.checkout);
ordersRouter.get('/', validate('query', paginationQuerySchema), controller.list);
ordersRouter.get('/:id', validate('params', idParamSchema), controller.get);
ordersRouter.post('/:id/cancel', validate('params', idParamSchema), controller.cancel);
