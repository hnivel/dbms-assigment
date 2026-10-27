import { Router } from 'express';
import { checkoutSchema } from '@bk-mart/shared';
import { requireAuth } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './orders.controller.js';

export const ordersRouter = Router();

ordersRouter.use(requireAuth);
ordersRouter.post('/', validate('body', checkoutSchema), controller.checkout);
