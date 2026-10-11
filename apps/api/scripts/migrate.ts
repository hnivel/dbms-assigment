import { fileURLToPath } from 'node:url';
import { runner } from 'node-pg-migrate';
import { env } from '../src/config/env.js';

// Usage: pnpm migrate [up|down] [count]. Connection settings come from the PG* variables.
const direction = process.argv[2] === 'down' ? 'down' : 'up';
const count = process.argv[3] ? Number(process.argv[3]) : direction === 'down' ? 1 : Infinity;

await runner({
  databaseUrl: {
    host: env.PGHOST,
    port: env.PGPORT,
    user: env.PGUSER,
    password: env.PGPASSWORD,
    database: env.PGDATABASE,
  },
  dir: fileURLToPath(new URL('../migrations', import.meta.url)),
  migrationsTable: 'pgmigrations',
  direction,
  count,
  log: (message) => console.log(message),
});
