import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// Integration tests use the databases started with `pnpm db:up`, but their own PostgreSQL database
// and Redis database, so they never write into the shop's data.
if (existsSync('../../.env')) process.loadEnvFile('../../.env');

export const testDatabases = {
  PGDATABASE: `${process.env.PGDATABASE ?? 'bkmart'}_test`,
  REDIS_DB: '1',
};

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/integration/**/*.test.ts'],
    env: { NODE_ENV: 'test', ...testDatabases },
    globalSetup: ['test/integration/global-setup.ts'],
    testTimeout: 30_000,
    fileParallelism: false,
  },
});
