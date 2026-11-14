/** Every Redis key used by the API, with its expiry (see PLAN.md section 4.2). */
export const redisKeys = {
  cart: (userId: number) => `cart:${userId}`,
  productDetail: (productId: number) => `cache:product:${productId}`,
  productSearch: (queryHash: string) => `cache:search:${queryHash}`,
  productSearchGeneration: 'cache:search:generation',
  bestsellers: 'bestsellers',
  checkoutRate: (userId: number, minute: number) => `rate:checkout:${userId}:${minute}`,
  checkoutLock: (userId: number) => `lock:checkout:${userId}`,
  loginAttempts: (clientIp: string, email: string) => `rate:login:${clientIp}:${email}`,
  flashSaleStock: (saleId: number) => `flash:${saleId}:stock`,
};

export const ttlSeconds = {
  cart: 7 * 24 * 60 * 60,
  productDetail: 5 * 60,
  productSearch: 60,
  checkoutRate: 60,
  checkoutLock: 30,
  loginAttempts: 15 * 60,
};
