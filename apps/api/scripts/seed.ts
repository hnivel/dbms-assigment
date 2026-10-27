import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { pool } from '../src/db/pool.js';

// Small deterministic data set for development. The full data set
// (PLAN.md section 4.1: 10,000 products, 50,000 orders, ...) is added in sprint 5.
const ADMIN_EMAIL = 'admin@bkmart.local';
const PRODUCTS_PER_CATEGORY = 40;
const REVIEWER_COUNT = 30;
const REVIEW_COUNT = 600;

interface CategorySpec {
  name: string;
  noun: string;
  brands: string[];
  minPrice: number;
  maxPrice: number;
}

const CATEGORIES: CategorySpec[] = [
  {
    name: 'Phones',
    noun: 'Phone',
    brands: ['Samsung', 'Apple', 'Xiaomi', 'OPPO', 'Google'],
    minPrice: 3_000_000,
    maxPrice: 35_000_000,
  },
  {
    name: 'Laptops',
    noun: 'Laptop',
    brands: ['Dell', 'Lenovo', 'ASUS', 'HP', 'Apple'],
    minPrice: 10_000_000,
    maxPrice: 60_000_000,
  },
  {
    name: 'Headphones',
    noun: 'Wireless Headphones',
    brands: ['Sony', 'JBL', 'Bose', 'Sennheiser', 'Anker'],
    minPrice: 300_000,
    maxPrice: 8_000_000,
  },
  {
    name: 'Chargers',
    noun: 'Fast Charger',
    brands: ['Anker', 'Baseus', 'Ugreen', 'Belkin', 'Samsung'],
    minPrice: 100_000,
    maxPrice: 1_500_000,
  },
  {
    name: 'Smartwatches',
    noun: 'Smartwatch',
    brands: ['Apple', 'Garmin', 'Huawei', 'Amazfit', 'Samsung'],
    minPrice: 1_000_000,
    maxPrice: 20_000_000,
  },
];
const MODEL_SUFFIXES = ['Lite', 'Pro', 'Max', 'Ultra', 'Plus', 'Air', 'Mini', 'SE'];

// mulberry32: tiny seeded generator so every machine gets the same catalogue.
function createRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = createRandom(261);
const randomInt = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
const pick = <T>(items: T[]) => items[randomInt(0, items.length - 1)]!;

async function seedAdmin() {
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!adminPassword) throw new Error('Set SEED_ADMIN_PASSWORD in .env before seeding');
  await pool.query(
    `INSERT INTO users (email, password_hash, full_name, role)
     VALUES ($1, $2, 'Shop Admin', 'admin')
     ON CONFLICT (email) DO NOTHING`,
    [ADMIN_EMAIL, await argon2.hash(adminPassword)],
  );
}

async function seedCategories(): Promise<Map<string, number>> {
  await pool.query(
    'INSERT INTO categories (name) SELECT unnest($1::text[]) ON CONFLICT (name) DO NOTHING',
    [CATEGORIES.map((category) => category.name)],
  );
  const { rows } = await pool.query<{ id: number; name: string }>(
    'SELECT id, name FROM categories',
  );
  return new Map(rows.map((row) => [row.name, row.id]));
}

async function seedProducts(categoryIds: Map<string, number>): Promise<number[]> {
  const categoryColumn: number[] = [];
  const names: string[] = [];
  const descriptions: string[] = [];
  const prices: number[] = [];
  const stocks: number[] = [];
  const ageDays: number[] = [];

  for (const spec of CATEGORIES) {
    for (let index = 1; index <= PRODUCTS_PER_CATEGORY; index++) {
      const brand = pick(spec.brands);
      const name = `${brand} ${spec.noun} ${pick(MODEL_SUFFIXES)} ${randomInt(1, 20)}${index}`;
      categoryColumn.push(categoryIds.get(spec.name)!);
      names.push(name);
      descriptions.push(`${name} from ${brand}, sold by BK Mart with a 12-month warranty.`);
      prices.push(Math.round(randomInt(spec.minPrice, spec.maxPrice) / 10_000) * 10_000);
      stocks.push(random() < 0.1 ? 0 : randomInt(1, 120));
      ageDays.push(randomInt(0, 365));
    }
  }

  const { rows } = await pool.query<{ id: number }>(
    `WITH new_products AS (
         INSERT INTO products (category_id, name, description, price, created_at)
         SELECT category_id, name, description, price, now() - make_interval(days => age_days)
         FROM unnest($1::bigint[], $2::text[], $3::text[], $4::numeric[], $5::int[])
              AS input(category_id, name, description, price, age_days)
         RETURNING id, name
     )
     INSERT INTO inventory (product_id, stock)
     SELECT new_products.id, input.stock
     FROM new_products
     JOIN unnest($2::text[], $6::int[]) AS input(name, stock) USING (name)
     RETURNING product_id AS id`,
    [categoryColumn, names, descriptions, prices, ageDays, stocks],
  );
  return rows.map((row) => row.id);
}

async function seedReviews(productIds: number[]) {
  const emails = Array.from(
    { length: REVIEWER_COUNT },
    (_, index) => `customer${index + 1}@bkmart.local`,
  );
  // Reviewers never log in: each gets a hash of random bytes that matches no password.
  const passwordHashes = await Promise.all(emails.map(() => argon2.hash(randomBytes(32))));
  const { rows: reviewers } = await pool.query<{ id: number }>(
    `INSERT INTO users (email, password_hash, full_name)
     SELECT email, password_hash, 'Customer ' || ordinality
     FROM unnest($1::text[], $2::text[]) WITH ORDINALITY AS input(email, password_hash)
     ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
     RETURNING id`,
    [emails, passwordHashes],
  );

  const pairs = new Set<string>();
  while (pairs.size < REVIEW_COUNT) {
    pairs.add(`${pick(reviewers).id}:${pick(productIds)}`);
  }
  const userIds: number[] = [];
  const reviewedProductIds: number[] = [];
  const ratings: number[] = [];
  for (const pair of pairs) {
    const [userId, productId] = pair.split(':').map(Number);
    userIds.push(userId!);
    reviewedProductIds.push(productId!);
    ratings.push(random() < 0.7 ? randomInt(4, 5) : randomInt(1, 3));
  }
  await pool.query(
    `INSERT INTO reviews (user_id, product_id, rating, body)
     SELECT user_id, product_id, rating, 'Rated ' || rating || ' out of 5.'
     FROM unnest($1::bigint[], $2::bigint[], $3::smallint[]) AS input(user_id, product_id, rating)
     ON CONFLICT (user_id, product_id) DO NOTHING`,
    [userIds, reviewedProductIds, ratings],
  );
}

await seedAdmin();
const categoryIds = await seedCategories();
const { rows } = await pool.query<{ count: number }>('SELECT count(*)::int AS count FROM products');
if (rows[0]!.count === 0) {
  const productIds = await seedProducts(categoryIds);
  await seedReviews(productIds);
  console.log(`Seeded ${productIds.length} products and ${REVIEW_COUNT} reviews`);
} else {
  console.log('Products already present, catalogue seed skipped');
}
console.log(`Admin account: ${ADMIN_EMAIL}`);
await pool.end();
