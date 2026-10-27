import pg from 'pg';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

// BIGINT (int8) and NUMERIC come back as strings by default; ids fit in a JS number, prices keep 2 decimals.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value) => Number(value));

export const pool = new pg.Pool({
  host: env.PGHOST,
  port: env.PGPORT,
  user: env.PGUSER,
  password: env.PGPASSWORD,
  database: env.PGDATABASE,
  max: env.PG_POOL_MAX,
});

/** Hot standby for read-only queries that tolerate replication lag; the primary when none is set. */
export const readPool = new pg.Pool({
  host: env.PGREAD_HOST ?? env.PGHOST,
  port: env.PGREAD_PORT ?? env.PGPORT,
  user: env.PGUSER,
  password: env.PGPASSWORD,
  database: env.PGDATABASE,
  max: env.PG_POOL_MAX,
});

for (const [name, client] of [
  ['primary', pool],
  ['replica', readPool],
] as const) {
  client.on('error', (error) =>
    logger.error({ err: error }, `idle PostgreSQL ${name} client error`),
  );
}

export type Queryable = pg.Pool | pg.PoolClient;
