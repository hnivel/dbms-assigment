import type { RequestHandler } from 'express';
import type {
  CreateProductInput,
  IdParam,
  ProductSearchQuery,
  UpdateProductInput,
  UpdateStockInput,
} from '@bk-mart/shared';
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

export const createProduct: RequestHandler = async (_req, res) => {
  res.status(201).json(await service.createProduct(res.locals.body as CreateProductInput));
};

export const getAdminProduct: RequestHandler = async (_req, res) => {
  const { id } = res.locals.params as IdParam;
  res.json(await service.getAdminProduct(id));
};

export const updateProduct: RequestHandler = async (_req, res) => {
  const { id } = res.locals.params as IdParam;
  res.json(await service.updateProduct(id, res.locals.body as UpdateProductInput));
};

export const deleteProduct: RequestHandler = async (_req, res) => {
  const { id } = res.locals.params as IdParam;
  await service.deleteProduct(id);
  res.status(204).end();
};

export const updateStock: RequestHandler = async (_req, res) => {
  const { id } = res.locals.params as IdParam;
  const { stock } = res.locals.body as UpdateStockInput;
  res.json(await service.updateStock(id, stock));
};
