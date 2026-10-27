import { Router, type Response } from 'express';
import { statsRangeQuerySchema, type StatsRangeQuery } from '@bk-mart/shared';
import { requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as repository from './stats.repository.js';

const DEFAULT_RANGE_DAYS = 30;
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

function rangeOf(res: Response): repository.DateRange & { limit: number } {
  const { from, to, limit } = res.locals.query as StatsRangeQuery;
  const end = to ?? isoDay(new Date());
  const start = from ?? isoDay(new Date(Date.parse(end) - DEFAULT_RANGE_DAYS * 86_400_000));
  return { from: start, to: end, limit };
}

export const adminStatsRouter = Router();

adminStatsRouter.use(requireRole('admin'), validate('query', statsRangeQuerySchema));
adminStatsRouter.get('/revenue', async (_req, res) => {
  const range = rangeOf(res);
  const [perDay, perCategory] = await Promise.all([
    repository.revenuePerDay(range),
    repository.revenuePerCategory(range),
  ]);
  res.json({ from: range.from, to: range.to, perDay, perCategory });
});
adminStatsRouter.get('/top-products', async (_req, res) => {
  const range = rangeOf(res);
  res.json(await repository.topProducts(range, range.limit));
});
adminStatsRouter.get('/top-customers', async (_req, res) => {
  const range = rangeOf(res);
  res.json(await repository.customersAboveAverage(range, range.limit));
});
