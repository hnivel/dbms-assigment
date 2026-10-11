import { Router } from 'express';
import {
  createCategorySchema,
  idParamSchema,
  paginationQuerySchema,
  updateCategorySchema,
} from '@bk-mart/shared';
import { requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './categories.controller.js';

export const categoriesRouter = Router();
export const adminCategoriesRouter = Router();

categoriesRouter.get('/', validate('query', paginationQuerySchema), controller.list);
categoriesRouter.get('/:id', validate('params', idParamSchema), controller.get);

adminCategoriesRouter.use(requireRole('admin'));
adminCategoriesRouter.post('/', validate('body', createCategorySchema), controller.create);
adminCategoriesRouter.patch(
  '/:id',
  validate('params', idParamSchema),
  validate('body', updateCategorySchema),
  controller.update,
);
adminCategoriesRouter.delete('/:id', validate('params', idParamSchema), controller.remove);
