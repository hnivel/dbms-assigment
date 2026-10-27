import type { Request, RequestHandler } from 'express';
import type { CheckoutInput } from '@bk-mart/shared';
import * as service from './orders.service.js';

const currentUserId = (req: Request) => req.session.user!.id;

export const checkout: RequestHandler = async (req, res) => {
  res
    .status(201)
    .json(await service.checkout(currentUserId(req), res.locals.body as CheckoutInput));
};
