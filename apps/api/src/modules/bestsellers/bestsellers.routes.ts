import { Router } from 'express';
import { bestSellersQuerySchema, type BestSellersQuery } from '@bk-mart/shared';
import { requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as service from './bestsellers.service.js';

export const bestsellersRouter = Router();
export const adminBestsellersRouter = Router();

bestsellersRouter.get('/', validate('query', bestSellersQuerySchema), async (_req, res) => {
  const { limit } = res.locals.query as BestSellersQuery;
  res.json(await service.topProducts(limit));
});

adminBestsellersRouter.use(requireRole('admin'));
adminBestsellersRouter.post('/rebuild', async (_req, res) => {
  res.json(await service.rebuild());
});
