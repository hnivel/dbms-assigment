import { Router } from 'express';
import { createAddressSchema, idParamSchema, updateAddressSchema } from '@bk-mart/shared';
import { requireAuth } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './addresses.controller.js';

export const addressesRouter = Router();

addressesRouter.use(requireAuth);
addressesRouter.get('/', controller.list);
addressesRouter.post('/', validate('body', createAddressSchema), controller.create);
addressesRouter.patch(
  '/:id',
  validate('params', idParamSchema),
  validate('body', updateAddressSchema),
  controller.update,
);
addressesRouter.delete('/:id', validate('params', idParamSchema), controller.remove);
