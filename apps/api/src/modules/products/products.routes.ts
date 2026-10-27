import { Router } from 'express';
import { idParamSchema, productSearchQuerySchema } from '@bk-mart/shared';
import { validate } from '../../middleware/validate.js';
import * as controller from './products.controller.js';

export const productsRouter = Router();

productsRouter.get('/', validate('query', productSearchQuerySchema), controller.search);
productsRouter.get('/:id', validate('params', idParamSchema), controller.getDetail);
