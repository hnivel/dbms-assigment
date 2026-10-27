import type { RequestHandler } from 'express';
import type { IdParam, ProductSearchQuery } from '@bk-mart/shared';
import * as service from './products.service.js';

export const search: RequestHandler = async (_req, res) => {
  const { result, cache } = await service.search(res.locals.query as ProductSearchQuery);
  res.set('X-Cache', cache).json(result);
};

export const getDetail: RequestHandler = async (_req, res) => {
  const { id } = res.locals.params as IdParam;
  const { product, cache } = await service.getDetail(id);
  res.set('X-Cache', cache).json(product);
};
