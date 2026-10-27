import { Router } from 'express';
import {
  createReviewSchema,
  idParamSchema,
  paginationQuerySchema,
  updateReviewSchema,
  type CreateReviewInput,
  type IdParam,
  type PaginationQuery,
  type UpdateReviewInput,
} from '@bk-mart/shared';
import { requireAuth } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as service from './reviews.service.js';

export const reviewsRouter = Router();

reviewsRouter.get(
  '/products/:id/reviews',
  validate('params', idParamSchema),
  validate('query', paginationQuerySchema),
  async (_req, res) => {
    const { id } = res.locals.params as IdParam;
    res.json(await service.listForProduct(id, res.locals.query as PaginationQuery));
  },
);

reviewsRouter.post(
  '/products/:id/reviews',
  requireAuth,
  validate('params', idParamSchema),
  validate('body', createReviewSchema),
  async (req, res) => {
    const { id } = res.locals.params as IdParam;
    const review = await service.create(
      req.session.user!.id,
      id,
      res.locals.body as CreateReviewInput,
    );
    res.status(201).json(review);
  },
);

reviewsRouter.patch(
  '/reviews/:id',
  requireAuth,
  validate('params', idParamSchema),
  validate('body', updateReviewSchema),
  async (req, res) => {
    const { id } = res.locals.params as IdParam;
    res.json(await service.update(req.session.user!.id, id, res.locals.body as UpdateReviewInput));
  },
);

reviewsRouter.delete(
  '/reviews/:id',
  requireAuth,
  validate('params', idParamSchema),
  async (req, res) => {
    const { id } = res.locals.params as IdParam;
    await service.remove(req.session.user!.id, id);
    res.status(204).end();
  },
);
