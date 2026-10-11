import argon2 from 'argon2';
import { pool } from '../src/db/pool.js';

// Minimal seed so the stack is usable right after setup. The full data set
// (PLAN.md section 4.1: 10,000 products, 50,000 orders, ...) is added in sprint 5.
const ADMIN_EMAIL = 'admin@bkmart.local';
const CATEGORIES = ['Phones', 'Laptops', 'Headphones', 'Chargers', 'Smartwatches'];

const adminPassword = process.env.SEED_ADMIN_PASSWORD;
if (!adminPassword) {
  throw new Error('Set SEED_ADMIN_PASSWORD in .env before seeding');
}

await pool.query(
  `INSERT INTO users (email, password_hash, full_name, role)
   VALUES ($1, $2, 'Shop Admin', 'admin')
   ON CONFLICT (email) DO NOTHING`,
  [ADMIN_EMAIL, await argon2.hash(adminPassword)],
);
await pool.query(
  `INSERT INTO categories (name) SELECT unnest($1::text[]) ON CONFLICT (name) DO NOTHING`,
  [CATEGORIES],
);

console.log(`Seeded admin account ${ADMIN_EMAIL} and ${CATEGORIES.length} categories`);
await pool.end();
