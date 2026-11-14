import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { addressesRouter } from './modules/addresses/addresses.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import {
  adminBestsellersRouter,
  bestsellersRouter,
} from './modules/bestsellers/bestsellers.routes.js';
import { cartRouter } from './modules/cart/cart.routes.js';
import { adminCategoriesRouter, categoriesRouter } from './modules/categories/categories.routes.js';
import {
  adminFlashSalesRouter,
  flashSalesRouter,
} from './modules/flash-sales/flash-sales.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { adminLabRouter } from './modules/lab/lab.routes.js';
import { adminOrdersRouter, ordersRouter } from './modules/orders/orders.routes.js';
import { adminProductsRouter, productsRouter } from './modules/products/products.routes.js';
import { reviewsRouter } from './modules/reviews/reviews.routes.js';
import { adminStatsRouter } from './modules/stats/stats.routes.js';
import { sessionMiddleware } from './session.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: env.WEB_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(pinoHttp({ logger }));

  const api = express.Router();
  api.use('/health', healthRouter);
  api.use(sessionMiddleware);
  api.use('/auth', authRouter);
  api.use('/addresses', addressesRouter);
  api.use('/categories', categoriesRouter);
  api.use('/products', productsRouter);
  api.use('/cart', cartRouter);
  api.use('/orders', ordersRouter);
  api.use('/bestsellers', bestsellersRouter);
  api.use('/flash-sales', flashSalesRouter);
  api.use(reviewsRouter);
  api.use('/admin/categories', adminCategoriesRouter);
  api.use('/admin/products', adminProductsRouter);
  api.use('/admin/bestsellers', adminBestsellersRouter);
  api.use('/admin/stats', adminStatsRouter);
  api.use('/admin/orders', adminOrdersRouter);
  api.use('/admin/flash-sales', adminFlashSalesRouter);
  api.use('/admin/lab', adminLabRouter);

  app.use('/api', api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
