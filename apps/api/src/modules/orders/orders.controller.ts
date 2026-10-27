import type { Request, RequestHandler } from 'express';
import type {
  AdminOrderQuery,
  CheckoutInput,
  IdParam,
  PaginationQuery,
  UpdateOrderStatusInput,
} from '@bk-mart/shared';
import * as service from './orders.service.js';

const currentUserId = (req: Request) => req.session.user!.id;

export const checkout: RequestHandler = async (req, res) => {
  res
    .status(201)
    .json(await service.checkout(currentUserId(req), res.locals.body as CheckoutInput));
};

export const list: RequestHandler = async (req, res) => {
  res.json(await service.listOrders(currentUserId(req), res.locals.query as PaginationQuery));
};

export const get: RequestHandler = async (req, res) => {
  const { id } = res.locals.params as IdParam;
  res.json(await service.getOrder(currentUserId(req), id));
};

export const cancel: RequestHandler = async (req, res) => {
  const { id } = res.locals.params as IdParam;
  res.json(await service.cancelOrder(currentUserId(req), id));
};

export const listAll: RequestHandler = async (_req, res) => {
  res.json(await service.listAllOrders(res.locals.query as AdminOrderQuery));
};

export const getAny: RequestHandler = async (_req, res) => {
  const { id } = res.locals.params as IdParam;
  res.json(await service.getAnyOrder(id));
};

export const updateStatus: RequestHandler = async (_req, res) => {
  const { id } = res.locals.params as IdParam;
  const { status } = res.locals.body as UpdateOrderStatusInput;
  res.json(await service.updateOrderStatus(id, status));
};
