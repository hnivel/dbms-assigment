import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// Integration tests use the real databases started with `pnpm db:up`.
if (existsSync('../../.env')) process.loadEnvFile('../../.env');

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/integration/**/*.test.ts'],
    env: { NODE_ENV: 'test' },
    testTimeout: 30_000,
    fileParallelism: false,
  },
});
