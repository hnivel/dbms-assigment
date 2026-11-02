import { Router } from 'express';
import {
  flashSaleOvercommitSchema,
  flashSaleRaceSchema,
  orderPickersSchema,
  type FlashSaleOvercommitInput,
  type FlashSaleRaceInput,
  type OrderPickersInput,
} from '@bk-mart/shared';
import { isProduction } from '../../config/env.js';
import { notFound } from '../../lib/errors.js';
import { requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as service from './lab.service.js';

/** Concurrency experiments on demo data; they create orders and sales, so never in production. */
export const adminLabRouter = Router();

adminLabRouter.use(requireRole('admin'), (_req, _res, next) =>
  next(isProduction ? notFound() : undefined),
);
adminLabRouter.post(
  '/flash-sale-race',
  validate('body', flashSaleRaceSchema),
  async (_req, res) => {
    res.json(await service.raceFlashSale(res.locals.body as FlashSaleRaceInput));
  },
);
adminLabRouter.post(
  '/flash-sale-overcommit',
  validate('body', flashSaleOvercommitSchema),
  async (_req, res) => {
    res.json(await service.raceFlashSaleOvercommit(res.locals.body as FlashSaleOvercommitInput));
  },
);
adminLabRouter.post('/order-pickers', validate('body', orderPickersSchema), async (_req, res) => {
  res.json(await service.raceOrderPickers(res.locals.body as OrderPickersInput));
});
