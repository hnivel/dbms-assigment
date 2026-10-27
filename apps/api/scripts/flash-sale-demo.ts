import type { FlashSaleBuyMode } from '@bk-mart/shared';
import { pool } from '../src/db/pool.js';
import { AppError } from '../src/lib/errors.js';
import * as flashSales from '../src/modules/flash-sales/flash-sales.service.js';
import { redis } from '../src/redis/client.js';
import { ensureBuyers, prepareProduct } from './demo-buyers.js';

// Scenario 5 of SCENARIOS.md: BUYERS customers press "Buy" at the same moment for UNITS units.
const BUYERS = Number(process.argv[2] ?? 200);
const UNITS = Number(process.argv[3] ?? 50);
const MODES: FlashSaleBuyMode[] = ['naive', 'postgres', 'redis'];

interface ModeResult {
  mode: FlashSaleBuyMode;
  sold: number;
  refused: number;
  failed: number;
  oversold: number;
  milliseconds: number;
}

async function runMode(
  mode: FlashSaleBuyMode,
  productId: number,
  buyerIds: number[],
): Promise<ModeResult> {
  const now = Date.now();
  const sale = await flashSales.create({
    productId,
    quantity: UNITS,
    price: 1_000_000,
    startsAt: new Date(now - 60_000).toISOString(),
    endsAt: new Date(now + 10 * 60_000).toISOString(),
  });

  const started = performance.now();
  const outcomes = await Promise.allSettled(
    buyerIds.map((buyerId) => flashSales.buy(sale.id, buyerId, mode)),
  );
  const milliseconds = Math.round(performance.now() - started);

  const sold = outcomes.filter((outcome) => outcome.status === 'fulfilled').length;
  const refused = outcomes.filter(
    (outcome) =>
      outcome.status === 'rejected' &&
      outcome.reason instanceof AppError &&
      outcome.reason.status === 409,
  ).length;
  return {
    mode,
    sold,
    refused,
    failed: BUYERS - sold - refused,
    oversold: Math.max(0, sold - UNITS),
    milliseconds,
  };
}

await redis.connect();
const buyerIds = await ensureBuyers(BUYERS, 'flash-buyer');
const productId = await prepareProduct(BUYERS * MODES.length);
console.log(`${BUYERS} simultaneous buyers, ${UNITS} units per sale, product ${productId}\n`);

const results: ModeResult[] = [];
for (const mode of MODES) results.push(await runMode(mode, productId, buyerIds));
console.table(results);

await Promise.all([pool.end(), redis.close()]);
