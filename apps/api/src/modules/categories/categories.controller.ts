import type { RequestHandler } from 'express';
import type {
  CreateCategoryInput,
  IdParam,
  PaginationQuery,
  UpdateCategoryInput,
} from '@bk-mart/shared';
import * as service from './categories.service.js';

export const list: RequestHandler = async (_req, res) => {
  res.json(await service.list(res.locals.query as PaginationQuery));
};

export const get: RequestHandler = async (_req, res) => {
  const { id } = res.locals.params as IdParam;
  res.json(await service.get(id));
};

export const create: RequestHandler = async (_req, res) => {
  res.status(201).json(await service.create(res.locals.body as CreateCategoryInput));
};

export const update: RequestHandler = async (_req, res) => {
  const { id } = res.locals.params as IdParam;
  res.json(await service.update(id, res.locals.body as UpdateCategoryInput));
};

export const remove: RequestHandler = async (_req, res) => {
  const { id } = res.locals.params as IdParam;
  await service.remove(id);
  res.status(204).end();
};
