import { execFileSync } from 'node:child_process';
import pg from 'pg';
import { testDatabases } from '../../vitest.integration.config.js';

/** Creates the test database on first use, then brings its schema and seed data up to date. */
export default async function setup() {
  const admin = new pg.Client({ database: process.env.PGDATABASE ?? 'bkmart' });
  await admin.connect();
  try {
    const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      testDatabases.PGDATABASE,
    ]);
    if (rowCount === 0) await admin.query(`CREATE DATABASE "${testDatabases.PGDATABASE}"`);
  } finally {
    await admin.end();
  }

  const env = { ...process.env, ...testDatabases };
  execFileSync('pnpm', ['migrate'], { env, stdio: 'ignore' });
  execFileSync('pnpm', ['seed'], { env, stdio: 'ignore' });
}
