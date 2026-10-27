import { Router } from 'express';
import {
  createFlashSaleSchema,
  flashSaleBuyQuerySchema,
  idParamSchema,
  type CreateFlashSaleInput,
  type FlashSaleBuyQuery,
  type IdParam,
} from '@bk-mart/shared';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as service from './flash-sales.service.js';

export const flashSalesRouter = Router();
export const adminFlashSalesRouter = Router();

flashSalesRouter.get('/active', async (_req, res) => {
  res.json(await service.listActive());
});
flashSalesRouter.post(
  '/:id/buy',
  requireAuth,
  validate('params', idParamSchema),
  validate('query', flashSaleBuyQuerySchema),
  async (req, res) => {
    const { id } = res.locals.params as IdParam;
    const { mode } = res.locals.query as FlashSaleBuyQuery;
    res.status(201).json(await service.buy(id, req.session.user!.id, mode));
  },
);

adminFlashSalesRouter.use(requireRole('admin'));
adminFlashSalesRouter.post('/', validate('body', createFlashSaleSchema), async (_req, res) => {
  res.status(201).json(await service.create(res.locals.body as CreateFlashSaleInput));
});
