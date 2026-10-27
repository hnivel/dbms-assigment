import type { Request, RequestHandler } from 'express';
import type { AddCartItemInput, ProductIdParam, UpdateCartItemInput } from '@bk-mart/shared';
import * as service from './cart.service.js';

const currentUserId = (req: Request) => req.session.user!.id;

export const get: RequestHandler = async (req, res) => {
  res.json(await service.getCart(currentUserId(req)));
};

export const addItem: RequestHandler = async (req, res) => {
  const { productId, quantity } = res.locals.body as AddCartItemInput;
  res.json(await service.addItem(currentUserId(req), productId, quantity));
};

export const updateItem: RequestHandler = async (req, res) => {
  const { productId } = res.locals.params as ProductIdParam;
  const { quantity } = res.locals.body as UpdateCartItemInput;
  res.json(await service.updateItem(currentUserId(req), productId, quantity));
};

export const removeItem: RequestHandler = async (req, res) => {
  const { productId } = res.locals.params as ProductIdParam;
  res.json(await service.removeItem(currentUserId(req), productId));
};

export const clear: RequestHandler = async (req, res) => {
  await service.clear(currentUserId(req));
  res.status(204).end();
};
