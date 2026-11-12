# Application Plan: E-commerce Application using PostgreSQL and Redis

## 1. What is the application

**BK Mart** is the online store of a single retailer selling consumer electronics and accessories: phones, laptops, headphones and chargers. Customers use it to find products, compare them through ratings and reviews, buy them and follow their orders. The shop's staff use it to manage the catalogue and the stock, process orders, run limited-quantity flash sales and follow sales.

The shop has the two kinds of load that this assignment compares:

- **Money and stock must never be wrong.** An order, its payment and the stock it consumes are recorded together or not at all, even when many customers buy the last units at the same moment. This data lives in **PostgreSQL**, the system of record.
- **Most traffic is fast, repeated and short-lived.** Product pages are read far more often than they change, login sessions and carts are touched on every click and expire by themselves, and the best-seller ranking changes with every order. This data lives in **Redis**, in front of PostgreSQL.

## 2. Users and roles

| Role | Description |
|---|---|
| Guest | Browses and searches products, views product details |
| Customer | Guest abilities plus cart, checkout, orders, reviews |
| Admin | Manages products, stock and orders; views the sales dashboard |

## 3. Functional requirements

| ID | Priority | Requirement | Actor | DBMS used |
|---|---|---|---|---|
| FR0 | [Must] | Register, log in, log out; sessions stored in Redis with a sliding 30-minute expiry | All | Redis (session JSON string + TTL), PostgreSQL (users) |
| FR1 | [Must] | Search and filter products by keyword, category, price range and in-stock only; sort by price, newest or rating; paginated | Guest | PostgreSQL (indexes), Redis (cached first page of popular queries) |
| FR2 | [Must] | View product detail with average rating, review count and stock status | Guest | PostgreSQL (join + aggregate), Redis cache-aside with LFU eviction |
| FR3 | [Must] | Manage cart: add item, change quantity, remove item, view cart total; cart expires after 7 days of inactivity | Customer | Redis (Hash per customer + TTL), PostgreSQL (prices and stock check) |
| FR4 | [Must] | Checkout: create order from cart in one ACID transaction (order, order items, stock decrement, payment record); rejected if stock is insufficient; checkout attempts rate-limited | Customer | PostgreSQL (transaction, row locks), Redis (rate limit counter) |
| FR5 | [Must] | View order history and order detail; cancel an order while it is still pending (stock is restored) | Customer | PostgreSQL (join, update in a transaction) |
| FR6 | [Must] | Write, edit and delete a review (1 to 5 stars + text), only for products the customer has received | Customer | PostgreSQL (subquery check, insert/update/delete), cache invalidation in Redis |
| FR7 | [Must] | Admin: create, update and delete products and categories; adjust stock | Admin | PostgreSQL, Redis cache invalidation |
| FR8 | [Must] | Admin: list and filter orders by status and date; update order status (pending, paid, shipped, delivered, cancelled) | Admin | PostgreSQL |
| FR9 | [Must] | Admin: sales dashboard with revenue per day and per category, top products, and customers spending above the average | Admin | PostgreSQL (aggregates, subqueries) |
| FR10 | [Must] | Best sellers: ranking of products by units sold, shown on the home page and updated at every order | Guest | Redis (Sorted Set), PostgreSQL (rebuild from order items) |
| FR11 | [Should] | Flash sale: a limited-quantity product that many customers buy at the same moment, without overselling | Customer | PostgreSQL (`SELECT ... FOR UPDATE` / conditional update) vs Redis (atomic `DECR` / Lua) |
| FR12 | [Should] | Manage profile and shipping addresses | Customer | PostgreSQL |

## 4. Data design

### 4.1 PostgreSQL (system of record)

| Table | Key columns | Notes |
|---|---|---|
| `users` | id, email (unique), password_hash, full_name, role (customer/admin), created_at | |
| `addresses` | id, user_id (FK), line, city, phone, is_default | FR12; at most one default per user (partial unique index), changes serialised by locking the user row |
| `categories` | id, name (unique), parent_id (FK, nullable) | One level of nesting |
| `products` | id, category_id (FK), name, description, price, created_at, is_active | GIN trigram index on name, B-tree on (category_id, price) |
| `inventory` | product_id (PK, FK), stock, reserved, updated_at | Separate table so stock updates do not bloat `products` (fillfactor 70, see report E6) |
| `orders` | id, user_id (FK), address_id (FK), shipping_address (jsonb snapshot taken at checkout), flash_sale_id (FK, set for flash-sale orders so a cancellation returns the unit to the sale), status, total, created_at, updated_at | Index on (user_id, created_at), (status, created_at) |
| `order_items` | order_id (FK), product_id (FK), quantity, unit_price | PK (order_id, product_id) |
| `payments` | id, order_id (FK, unique), method, amount, status, paid_at | Simulated payment |
| `reviews` | id, user_id (FK), product_id (FK), rating (CHECK 1..5), body, created_at | UNIQUE (user_id, product_id) |
| `flash_sales` | id, product_id (FK), quantity, starts_at, ends_at | FR11 |

Constraints: `CHECK (stock >= 0)`, `CHECK (quantity > 0)`, foreign keys with `ON DELETE RESTRICT` for products that have orders (products are deactivated, not deleted, once sold).

Seed data (script, fixed random seed): 20 categories, 10,000 products, 2,000 customers, 50,000 orders, 120,000 order items, 30,000 reviews. Enough for visible index and cache effects.

### 4.2 Redis (hot, derived, short-lived data)

| Key | Type | TTL | Purpose |
|---|---|---|---|
| `session:{sessionId}` | String (JSON written by `connect-redis`: cookie, user id and role) | 30 min, sliding | FR0 login sessions |
| `cart:{userId}` | Hash (product_id to quantity) | 7 days, refreshed on change | FR3 |
| `cache:product:{id}` | String (JSON) | 5 min | FR2 product detail cache-aside |
| `cache:product:{id}:generation` | String counter | none | FR2 bumped on every invalidation; a cached copy built for an older generation is ignored |
| `cache:search:{hash of query}` | String (JSON) | 60 s | FR1 popular search pages; all share `cache:search:generation`, bumped by any product, stock, review or category change |
| `bestsellers` | Sorted Set (product_id to units sold) | none | FR10 |
| `rate:checkout:{userId}:{minute}` | String counter | 60 s | FR4 rate limit (5 per minute) |
| `rate:login:{ip}:{email}` | String counter | 15 min | FR0 at most 5 login attempts per client address and email; cleared by a successful login |
| `lock:checkout:{userId}` | String flag | 30 s | FR4 one checkout per customer at a time (no double submit) |
| `flash:{saleId}:stock` | String counter | until sale ends | FR11 Redis variant |

Redis configuration: `maxmemory 256mb`, `maxmemory-policy allkeys-lfu`, `appendonly yes`, `appendfsync everysec` (losing one second of carts or counters is acceptable; orders are never stored only in Redis).

Consistency rules: PostgreSQL is always the source of truth; every product, review or stock write deletes the matching `cache:*` keys; `bestsellers` can be rebuilt from `order_items` by an admin action.

## 5. Query-update type coverage (a to h)

| Type | Example in the application | Feature |
|---|---|---|
| a. Insert | `INSERT INTO orders ...`, `INSERT INTO order_items ...`; `INSERT INTO reviews ...`; admin creates a product | FR4, FR6, FR7 |
| b. Delete | Delete own review; admin deletes a category with no products; remove a cart item (`HDEL`) | FR6, FR7, FR3 |
| c. Update | Decrement stock at checkout; change order status; edit review; cancel order | FR4, FR5, FR6, FR8 |
| d. Single condition | `SELECT * FROM orders WHERE user_id = $1`; product by id | FR5, FR2 |
| e. Composite condition | `WHERE category_id = $1 AND price BETWEEN $2 AND $3 AND stock > 0 AND name ILIKE $4` | FR1, FR8 |
| f. Join | Order detail: `orders JOIN order_items JOIN products JOIN payments` | FR5, FR2 |
| g. Subquery | Review allowed only if `EXISTS (SELECT 1 FROM orders o JOIN order_items i ... WHERE o.status = 'delivered')`; customers whose spending is above `(SELECT AVG(total) ...)` | FR6, FR9 |
| h. Aggregate | `AVG(rating)`, `COUNT(*)` per product; `SUM(total)` per day and per category; top products by `SUM(quantity)` | FR2, FR9, FR10 |

## 6. Bonus

| Topic | Where it lives in the shop | Demo scenario |
|---|---|---|
| Data Storage & Management (4.1) | Sessions and carts in Redis with TTL; product page cache with LFU eviction; stock in its own `inventory` table with fillfactor 70 | Log in and add to cart, then show the `session:` and `cart:` keys and their TTL; open a product twice and compare response times (database, then cache) |
| Query Processing (4.2) | Product search and the sales dashboard | Run the search query under `EXPLAIN ANALYZE` with and without its trigram index and compare the plans |
| Transaction (4.3) | Checkout and order cancellation are single transactions | Check out with a simulated payment failure: the order, its items and the stock decrement are all rolled back; cancel an order and show the stock returned |
| Concurrency Control (4.4) | Flash sale (FR11) | A script sends 200 simultaneous purchases for 50 units: with the locked update and with the Redis counter exactly 50 orders succeed; the same script against a naive read-then-write version oversells |
| Scalability (4.6) | Product browsing served by a PostgreSQL streaming replica; Redis with a replica | Create a product as admin and see it on the replica moments later with the `pg_stat_replication` lag; stop the Redis replica and show the shop keeps working |

## 7. Architecture

```
React SPA (Vite, TypeScript, TailwindCSS, React Query)
        |  REST/JSON, HttpOnly session cookie
Node.js API (Express, TypeScript, zod validation)
   routes -> controllers -> services -> repositories
        |                         |
PostgreSQL 18 primary  --->  PostgreSQL 18 replica (read-only product queries)
Redis 8 (sessions, carts, cache, rankings, rate limits)  --->  Redis replica
```

- Libraries: `pg` (node-postgres) with raw SQL (no ORM, so every query type is visible and quotable), `redis` (node-redis), `argon2` for passwords, `zod`, `pino` logging. Frontend: React Router, React Query, TailwindCSS, Recharts for the dashboard and Lab charts.
- `docker-compose.yml` starts the databases: `postgres`, `postgres-replica`, `redis`, `redis-replica` (`pnpm db:up`). The API and the web app run with `pnpm dev`. Seed with `pnpm db:seed` (`pnpm db:seed full` for the demo volume).
- Repository layout: `apps/api` (Express API, `migrations/`, `scripts/` with seed and demos), `apps/web` (React SPA), `packages/shared` (zod schemas and types used by both), `docker-compose.yml` at the root.

### Main API endpoints

| Method and path | FR |
|---|---|
| `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` | FR0 |
| `PATCH /auth/me`, `GET/POST /addresses`, `PATCH/DELETE /addresses/:id` | FR12 |
| `GET /products?q=&category=&min=&max=&inStock=&sort=&page=` | FR1 |
| `GET /products/:id` | FR2 |
| `GET/POST/PATCH/DELETE /cart/items` | FR3 |
| `POST /orders` (checkout) | FR4 |
| `GET /orders`, `GET /orders/:id`, `POST /orders/:id/cancel` | FR5 |
| `POST /products/:id/reviews`, `PATCH/DELETE /reviews/:id` | FR6 |
| `POST/PATCH/DELETE /admin/products`, `/admin/categories`, `PUT /admin/products/:id/stock` | FR7 |
| `GET /admin/orders`, `PATCH /admin/orders/:id/status` | FR8 |
| `GET /admin/stats/revenue`, `/admin/stats/top-products`, `/admin/stats/top-customers` | FR9 |
| `GET /bestsellers` | FR10 |
| `POST /flash-sales/:id/buy` | FR11 |

### Screens

Home (best sellers, categories), Search results, Product detail (reviews), Cart, Checkout, Order history, Order detail, Profile and addresses, Login/Register; Admin: Products, Categories, Orders, Dashboard, Flash sales.
