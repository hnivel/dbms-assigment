import type {
  FlashSaleOvercommitInput,
  FlashSaleOvercommitResult,
  FlashSaleRaceInput,
  FlashSaleRaceResult,
  OrderPickersInput,
  OrderPickersResult,
} from '@bk-mart/shared';
import { pool } from '../../db/pool.js';
import { withTransaction } from '../../db/transaction.js';
import { AppError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { addUnitsSold } from '../bestsellers/bestsellers.store.js';
import * as flashSales from '../flash-sales/flash-sales.service.js';
import { deleteFlashSales } from '../flash-sales/flash-sales.repository.js';
import * as orders from '../orders/orders.repository.js';
import { claimNextOrderToShip } from '../orders/orders.service.js';
import { invalidateProductCache } from '../products/products.service.js';
import { ensureBuyers, prepareProduct } from './demo-data.js';

/** Enough stock that lab sales never run out of free units, even after many runs. */
const LAB_STOCK = 10_000;
const PACKING_MS = 50;

const errorCodeOf = (outcome: PromiseSettledResult<unknown>) =>
  outcome.status === 'rejected' && outcome.reason instanceof AppError ? outcome.reason.code : null;

async function timed<T>(run: () => Promise<T>) {
  const started = performance.now();
  const result = await run();
  return { result, milliseconds: Math.round(performance.now() - started) };
}

/** Every buyer presses "Buy" at the same moment on a fresh sale of `units` units. */
export async function raceFlashSale({
  mode,
  buyers,
  units,
}: FlashSaleRaceInput): Promise<FlashSaleRaceResult> {
  const buyerIds = await ensureBuyers(buyers, 'lab-buyer');
  const productId = await prepareProduct(LAB_STOCK);
  const now = Date.now();
  const sale = await flashSales.create({
    productId,
    quantity: units,
    price: 1_000_000,
    startsAt: new Date(now - 1_000).toISOString(),
    endsAt: new Date(now + 60_000).toISOString(),
  });

  const { result: outcomes, milliseconds } = await timed(() =>
    Promise.allSettled(buyerIds.map((buyerId) => flashSales.purchase(sale.id, buyerId, mode))),
  );
  const purchases = outcomes.flatMap((outcome) =>
    outcome.status === 'fulfilled' ? [outcome.value] : [],
  );
  const soldOut = outcomes.filter((outcome) => errorCodeOf(outcome) === 'SOLD_OUT').length;
  const busy = outcomes.filter((outcome) => errorCodeOf(outcome) === 'BUSY').length;
  return {
    mode,
    buyers,
    units,
    sold: purchases.length,
    soldOut,
    busy,
    failed: buyers - purchases.length - soldOut - busy,
    oversold: Math.max(0, purchases.length - units),
    retries: purchases.reduce((sum, purchase) => sum + purchase.retries, 0),
    milliseconds,
  };
}

/**
 * Several admins create a sale for the same product and time window at once, each for 40% of
 * the stock: at most two fit. The lab sales are deleted afterwards.
 */
export async function raceFlashSaleOvercommit({
  isolationLevel,
  admins,
}: FlashSaleOvercommitInput): Promise<FlashSaleOvercommitResult> {
  const productId = await prepareProduct(LAB_STOCK);
  const { rows } = await pool.query<{ stock: number }>(
    'SELECT stock FROM inventory WHERE product_id = $1',
    [productId],
  );
  const stock = rows[0]!.stock;
  const quantityPerSale = Math.floor(stock * 0.4);
  // A private window a year ahead, so no real or earlier lab sale overlaps it.
  const startsAt = Date.now() + 365 * 86_400_000;
  const input = {
    productId,
    quantity: quantityPerSale,
    price: 1_000_000,
    startsAt: new Date(startsAt).toISOString(),
    endsAt: new Date(startsAt + 1_000).toISOString(),
  };

  const { result: outcomes, milliseconds } = await timed(() =>
    Promise.allSettled(
      Array.from({ length: admins }, () =>
        flashSales.reserveSaleUnits(input, isolationLevel, flashSales.RACE_WINDOW_MS),
      ),
    ),
  );
  const created = outcomes.flatMap((outcome) =>
    outcome.status === 'fulfilled' ? [outcome.value] : [],
  );
  await deleteFlashSales(created.map(({ result }) => result));

  const unitsOnSale = created.length * quantityPerSale;
  return {
    isolationLevel,
    admins,
    stock,
    quantityPerSale,
    created: created.length,
    unitsOnSale,
    overcommitted: Math.max(0, unitsOnSale - stock),
    retries: created.reduce((sum, { retries }) => sum + retries, 0),
    milliseconds,
  };
}

/** Paid orders for the pickers to ship, placed by lab buyers. */
async function placePaidOrders(count: number) {
  const [buyerId] = (await ensureBuyers(1, 'lab-buyer')) as [number];
  const productId = await prepareProduct(LAB_STOCK);
  await withTransaction(async (client) => {
    for (let index = 0; index < count; index++) {
      const line = { productId, quantity: 1, unitPrice: 1_000_000 };
      const orderId = await orders.insertOrder(
        { userId: buyerId, addressId: null, total: line.unitPrice },
        client,
      );
      await orders.insertOrderItems(orderId, [line], client);
      await orders.adjustStock([line], client);
      await orders.insertPayment({ orderId, method: 'card', amount: line.unitPrice }, client);
      await orders.setOrderStatus(orderId, 'paid', client);
    }
  });
  await Promise.all([
    addUnitsSold([{ productId, quantity: count }]),
    invalidateProductCache(productId),
  ]).catch((error: unknown) => logger.warn({ err: error }, 'post-order Redis update failed'));
}

/** Every warehouse picker asks for the next paid order at the same moment. */
export async function raceOrderPickers({
  lock,
  workers,
}: OrderPickersInput): Promise<OrderPickersResult> {
  await placePaidOrders(workers);

  const { result: outcomes, milliseconds } = await timed(() =>
    Promise.allSettled(
      Array.from({ length: workers }, () => claimNextOrderToShip(lock, PACKING_MS)),
    ),
  );
  const claimed = outcomes.filter(
    (outcome) => outcome.status === 'fulfilled' && outcome.value !== null,
  ).length;
  const emptyHanded = outcomes.filter(
    (outcome) => outcome.status === 'fulfilled' && outcome.value === null,
  ).length;
  return {
    lock,
    workers,
    claimed,
    emptyHanded,
    busy: outcomes.filter((outcome) => errorCodeOf(outcome) === 'CONFLICT').length,
    milliseconds,
  };
}
