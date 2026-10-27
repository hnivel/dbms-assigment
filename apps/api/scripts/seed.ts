import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { pool } from '../src/db/pool.js';
import { rebuild as rebuildBestsellers } from '../src/modules/bestsellers/bestsellers.service.js';
import { redis } from '../src/redis/client.js';

// Deterministic data set. `pnpm db:seed` builds a small catalogue for development;
// `pnpm db:seed full` builds the PLAN.md section 4.1 volume used for the demos.
const ADMIN_EMAIL = 'admin@bkmart.local';

const SIZES = {
  small: { categories: 5, productsPerCategory: 40, customers: 30, reviews: 600, orders: 0 },
  full: {
    categories: 20,
    productsPerCategory: 500,
    customers: 2_000,
    reviews: 30_000,
    orders: 50_000,
  },
};
const size = SIZES[process.argv[2] === 'full' ? 'full' : 'small'];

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
  ...(
    [
      ['Tablets', 'Tablet', ['Apple', 'Samsung', 'Xiaomi', 'Lenovo'], 4_000_000, 30_000_000],
      ['Monitors', 'Monitor', ['Dell', 'LG', 'Samsung', 'ASUS'], 2_500_000, 25_000_000],
      [
        'Keyboards',
        'Mechanical Keyboard',
        ['Logitech', 'Keychron', 'Razer', 'Akko'],
        400_000,
        5_000_000,
      ],
      ['Mice', 'Wireless Mouse', ['Logitech', 'Razer', 'Microsoft', 'Rapoo'], 150_000, 3_000_000],
      [
        'Speakers',
        'Bluetooth Speaker',
        ['JBL', 'Sony', 'Marshall', 'Harman Kardon'],
        500_000,
        10_000_000,
      ],
      ['Power Banks', 'Power Bank', ['Anker', 'Xiaomi', 'Baseus', 'Ugreen'], 300_000, 2_000_000],
      ['Cables', 'USB-C Cable', ['Anker', 'Ugreen', 'Baseus', 'Belkin'], 80_000, 800_000],
      ['Cameras', 'Camera', ['Canon', 'Sony', 'Fujifilm', 'Nikon'], 8_000_000, 60_000_000],
      ['Gaming Consoles', 'Game Console', ['Sony', 'Nintendo', 'Microsoft'], 7_000_000, 18_000_000],
      ['Routers', 'Wi-Fi Router', ['TP-Link', 'ASUS', 'Xiaomi', 'Netgear'], 500_000, 8_000_000],
      ['Storage', 'Portable SSD', ['Samsung', 'SanDisk', 'WD', 'Kingston'], 900_000, 9_000_000],
      [
        'Earbuds',
        'Wireless Earbuds',
        ['Apple', 'Samsung', 'Sony', 'Soundpeats'],
        400_000,
        7_000_000,
      ],
      ['Phone Cases', 'Phone Case', ['Spigen', 'UAG', 'Nillkin', 'ESR'], 100_000, 1_200_000],
      ['Smart Home', 'Smart Plug', ['Xiaomi', 'TP-Link', 'Philips', 'Aqara'], 200_000, 3_000_000],
      ['Printers', 'Printer', ['HP', 'Canon', 'Epson', 'Brother'], 2_000_000, 15_000_000],
    ] as const
  ).map(([name, noun, brands, minPrice, maxPrice]) => ({
    name,
    noun,
    brands: [...brands],
    minPrice,
    maxPrice,
  })),
].slice(0, size.categories);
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
  const takenNames = new Set<string>();

  for (const spec of CATEGORIES) {
    for (let index = 1; index <= size.productsPerCategory; index++) {
      const brand = pick(spec.brands);
      // Names must be unique: inventory rows are matched to their product by name below.
      let name: string;
      do {
        name = `${brand} ${spec.noun} ${pick(MODEL_SUFFIXES)} ${randomInt(1, 20)}${index}`;
      } while (takenNames.has(name));
      takenNames.add(name);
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

async function seedCustomers(): Promise<{ id: number }[]> {
  const emails = Array.from(
    { length: size.customers },
    (_, index) => `customer${index + 1}@bkmart.local`,
  );
  // Seeded customers never log in: the hash of random bytes matches no password.
  const unusableHash = await argon2.hash(randomBytes(32));
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO users (email, password_hash, full_name)
     SELECT email, $2, 'Customer ' || ordinality
     FROM unnest($1::text[]) WITH ORDINALITY AS input(email)
     ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
     RETURNING id`,
    [emails, unusableHash],
  );
  return rows;
}

async function seedReviews(reviewers: { id: number }[], productIds: number[]) {
  const pairs = new Set<string>();
  while (pairs.size < size.reviews) {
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

/**
 * Order history generated inside PostgreSQL (seeded random, so every machine gets the same
 * orders). Recent orders are still pending or paid; older ones were shipped and delivered,
 * and about 8% were cancelled. Historical orders do not change today's stock.
 */
async function seedOrders(count: number) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT setseed(0.261)');
    await client.query(
      `WITH customers AS (
           SELECT array_agg(id ORDER BY id) AS ids FROM users WHERE email LIKE 'customer%@bkmart.local'
       ),
       placed AS (
           SELECT customers.ids[1 + floor(random() * cardinality(customers.ids))::int] AS user_id,
                  now() - random() * interval '365 days' AS created_at,
                  random() AS roll
           FROM generate_series(1, $1), customers
       )
       INSERT INTO orders (user_id, status, total, created_at, updated_at)
       SELECT user_id,
              CASE
                  WHEN roll < 0.08 THEN 'cancelled'
                  WHEN created_at > now() - interval '2 days' THEN (CASE WHEN roll < 0.5 THEN 'pending' ELSE 'paid' END)
                  WHEN created_at > now() - interval '5 days' THEN 'shipped'
                  ELSE 'delivered'
              END::order_status,
              0, created_at, created_at
       FROM placed
       ORDER BY created_at`,
      [count],
    );
    // 1 to 4 lines per order; a product drawn twice for one order keeps the first line.
    await client.query(
      `WITH catalogue AS (
           SELECT array_agg(id ORDER BY id) AS ids, array_agg(price ORDER BY id) AS prices FROM products
       )
       INSERT INTO order_items (order_id, product_id, quantity, unit_price)
       SELECT o.id, catalogue.ids[pick], 1 + floor(random() * 3)::int, catalogue.prices[pick]
       FROM orders o
       CROSS JOIN catalogue
       CROSS JOIN LATERAL generate_series(1, 1 + floor(random() * 4)::int + 0 * o.id) AS line
       CROSS JOIN LATERAL (SELECT 1 + floor(random() * cardinality(catalogue.ids))::int + 0 * line AS pick) AS chosen
       ON CONFLICT (order_id, product_id) DO NOTHING`,
    );
    await client.query(
      `UPDATE orders o
       SET total = lines.total
       FROM (SELECT order_id, sum(quantity * unit_price) AS total FROM order_items GROUP BY order_id) lines
       WHERE lines.order_id = o.id`,
    );
    await client.query(
      `INSERT INTO payments (order_id, method, amount, status, paid_at)
       SELECT id, CASE WHEN id % 3 = 0 THEN 'cod' ELSE 'card' END, total, 'succeeded', created_at
       FROM orders
       WHERE status IN ('paid', 'shipped', 'delivered')`,
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

await seedAdmin();
const categoryIds = await seedCategories();
const { rows } = await pool.query<{ count: number }>('SELECT count(*)::int AS count FROM products');
if (rows[0]!.count === 0) {
  const productIds = await seedProducts(categoryIds);
  const customers = await seedCustomers();
  await seedReviews(customers, productIds);
  if (size.orders > 0) await seedOrders(size.orders);

  await redis.connect();
  const { products: rankedProducts } = await rebuildBestsellers();
  await redis.close();
  console.log(
    `Seeded ${productIds.length} products, ${customers.length} customers, ` +
      `${size.reviews} reviews and ${size.orders} orders; ${rankedProducts} products ranked`,
  );
} else {
  console.log('Products already present, catalogue seed skipped (docker compose down -v to reset)');
}
console.log(`Admin account: ${ADMIN_EMAIL}`);
await pool.end();
