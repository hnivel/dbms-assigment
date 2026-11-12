import type { RequestHandler } from 'express';
import type { CreateAddressInput, IdParam, UpdateAddressInput } from '@bk-mart/shared';
import * as service from './addresses.service.js';

export const list: RequestHandler = async (req, res) => {
  res.json(await service.list(req.session.user!.id));
};

export const create: RequestHandler = async (req, res) => {
  const address = await service.create(req.session.user!.id, res.locals.body as CreateAddressInput);
  res.status(201).json(address);
};

export const update: RequestHandler = async (req, res) => {
  const { id } = res.locals.params as IdParam;
  res.json(await service.update(req.session.user!.id, id, res.locals.body as UpdateAddressInput));
};

export const remove: RequestHandler = async (req, res) => {
  const { id } = res.locals.params as IdParam;
  await service.remove(req.session.user!.id, id);
  res.status(204).end();
};
