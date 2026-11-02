import { MAX_CART_LINE_QUANTITY, type Cart, type CartLine } from '@bk-mart/shared';
import { conflict, notFound } from '../../lib/errors.js';
import { findPurchasableProducts } from '../products/products.repository.js';
import * as store from './cart.store.js';

const toCents = (amount: number) => Math.round(amount * 100);

/** Quantities come from Redis; names, prices and stock always come from PostgreSQL. */
export async function getCart(userId: number): Promise<Cart> {
  const quantities = await store.readCart(userId);
  const products = await findPurchasableProducts([...quantities.keys()]);
  const productsById = new Map(products.map((product) => [product.id, product]));

  const items: CartLine[] = [];
  for (const [productId, quantity] of quantities) {
    const product = productsById.get(productId);
    if (!product) {
      await store.removeLine(userId, productId);
      continue;
    }
    items.push({
      productId,
      name: product.name,
      price: product.price,
      quantity,
      stock: product.stock,
      available: product.isActive && product.stock >= quantity,
      lineTotal: toCents(product.price * quantity) / 100,
    });
  }

  const availableItems = items.filter((item) => item.available);
  return {
    items,
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    total: availableItems.reduce((sum, item) => sum + toCents(item.lineTotal), 0) / 100,
  };
}

async function assertQuantityAvailable(productId: number, quantity: number) {
  const [product] = await findPurchasableProducts([productId]);
  if (!product || !product.isActive) throw notFound('Product not found');
  if (quantity > MAX_CART_LINE_QUANTITY) {
    throw conflict(`At most ${MAX_CART_LINE_QUANTITY} units of one product per order`);
  }
  if (quantity > product.stock) throw conflict(`Only ${product.stock} left in stock`);
}

export async function addItem(userId: number, productId: number, quantity: number): Promise<Cart> {
  const newQuantity = await store.incrementLine(userId, productId, quantity);
  try {
    await assertQuantityAvailable(productId, newQuantity);
  } catch (error) {
    const restored = await store.incrementLine(userId, productId, -quantity);
    if (restored <= 0) await store.removeLine(userId, productId);
    throw error;
  }
  return getCart(userId);
}

export async function updateItem(
  userId: number,
  productId: number,
  quantity: number,
): Promise<Cart> {
  if ((await store.readLineQuantity(userId, productId)) === 0) {
    throw notFound('Product is not in the cart');
  }
  await assertQuantityAvailable(productId, quantity);
  await store.setLineQuantity(userId, productId, quantity);
  return getCart(userId);
}

export async function removeItem(userId: number, productId: number): Promise<Cart> {
  if (!(await store.removeLine(userId, productId))) throw notFound('Product is not in the cart');
  return getCart(userId);
}

export const clear = (userId: number) => store.clearCart(userId);
