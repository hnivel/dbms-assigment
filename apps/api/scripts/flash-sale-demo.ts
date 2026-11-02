import { flashSaleBuyModeSchema } from '@bk-mart/shared';
import { pool } from '../src/db/pool.js';
import { raceFlashSale } from '../src/modules/lab/lab.service.js';
import { redis } from '../src/redis/client.js';

// Scenario 5 of SCENARIOS.md: BUYERS customers press "Buy" at the same moment for UNITS units.
const BUYERS = Number(process.argv[2] ?? 200);
const UNITS = Number(process.argv[3] ?? 50);

await redis.connect();
console.log(`${BUYERS} simultaneous buyers, ${UNITS} units per sale\n`);

const results = [];
for (const mode of flashSaleBuyModeSchema.options) {
  results.push(await raceFlashSale({ mode, buyers: BUYERS, units: UNITS }));
}
console.table(results);

await Promise.all([pool.end(), redis.close()]);
