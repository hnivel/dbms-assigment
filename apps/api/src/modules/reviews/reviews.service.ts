import type {
  CreateReviewInput,
  Paginated,
  PaginationQuery,
  Review,
  UpdateReviewInput,
} from '@bk-mart/shared';
import { forbidden, notFound } from '../../lib/errors.js';
import { findPurchasableProducts } from '../products/products.repository.js';
import { invalidateProductCache } from '../products/products.service.js';
import * as repository from './reviews.repository.js';

export async function listForProduct(
  productId: number,
  query: PaginationQuery,
): Promise<Paginated<Review>> {
  const { items, total } = await repository.listProductReviews(productId, query);
  return { items, total, page: query.page, pageSize: query.pageSize };
}

export async function create(
  userId: number,
  productId: number,
  input: CreateReviewInput,
): Promise<Review> {
  const [product] = await findPurchasableProducts([productId]);
  if (!product?.isActive) throw notFound('Product not found');
  const id = await repository.insertReviewForDeliveredProduct({ userId, productId, ...input });
  if (id === null) throw forbidden('You can only review products delivered to you');
  await invalidateProductCache(productId);
  return (await repository.findReview(id))!;
}

export async function update(
  userId: number,
  id: number,
  input: UpdateReviewInput,
): Promise<Review> {
  const productId = await repository.updateOwnReview(id, userId, input);
  if (productId === null) throw notFound('Review not found');
  await invalidateProductCache(productId);
  return (await repository.findReview(id))!;
}

export async function remove(userId: number, id: number): Promise<void> {
  const productId = await repository.deleteOwnReview(id, userId);
  if (productId === null) throw notFound('Review not found');
  await invalidateProductCache(productId);
}
