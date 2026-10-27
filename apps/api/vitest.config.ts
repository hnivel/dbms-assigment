import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    exclude: ['test/integration/**'],
    env: {
      NODE_ENV: 'test',
      SESSION_SECRET: 'x'.repeat(32),
    },
  },
});
