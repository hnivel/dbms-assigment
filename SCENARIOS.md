# DBMS Scenarios in BK Mart

This document describes the database problems that BK Mart (see `PLAN.md`) has to solve, how the application solves each one with PostgreSQL and Redis, and how each solution is demonstrated. Every scenario is part of a normal shop feature; together they carry the theory topics of the report into the application, which is what the +2 bonus requires.

Each scenario follows the same structure:

- **Why it matters**: the business problem in the shop.
- **How we solve it**: the design.
- **What we use**: the PostgreSQL and Redis features involved.
- **Demonstration**: steps to show it on the running shop.
- **What it reflects**: what the result proves, with the related report section and our measured numbers (chapter 6 of the report).

Summary:

| # | Scenario | Feature | Main topic | Secondary topics |
|---|---|---|---|---|
| 1 | Login sessions and carts | Login, FR3 | Data Storage & Management | Scalability |
| 2 | Product page cache | FR2, FR7 | Data Storage & Management | Query Processing |
| 3 | Product search and its query plan | FR1 | Query Processing | Indexing |
| 4 | Checkout as one transaction | FR4, FR5 | Transaction | Concurrency Control |
| 5 | Flash sale without overselling | FR11 | Concurrency Control | Transaction |
| 6 | Best-seller ranking | FR1, FR4 | Data Storage & Management | Query Processing |
| 7 | Checkout rate limiting | FR4 | Data Storage & Management | Concurrency Control |
| 8 | Stock updates and table bloat | FR4, FR7 | Data Storage & Management | |
| 9 | Durability: what may be lost | All writes | Data Storage & Management | Transaction |
| 10 | Read replica and failover | FR1, FR2 | Scalability | |
| 11 | Concurrency lab: isolation levels and lock options | FR8, FR11 | Concurrency Control | Transaction |

---

## 1. Login sessions and carts

**Why it matters.** Every request of a logged-in customer reads the session, and every cart click writes it. The data is small, extremely hot and temporary: a session must disappear after 30 minutes of inactivity and a forgotten cart after 7 days. Kept in PostgreSQL, each touch would be a durable write (WAL flush) and each change a new row version that VACUUM must clean up later, plus a scheduled job to delete expired rows.

**How we solve it.** Sessions and carts live only in Redis. The session ID is a random token in an HttpOnly cookie; the server looks up `session:{id}` (a JSON string written by `connect-redis`) on every request and extends its expiry (sliding window). The cart is one Hash per customer. Checkout reads the cart from Redis, but prices and stock are always re-read from PostgreSQL, so a stale cart can never produce a wrong order.

**What we use.**
- Redis: Hash (`HSET`, `HGETALL`, `HINCRBY`, `HDEL`), `EXPIRE` with a sliding refresh, small Hashes stored in the compact `listpack` encoding.
- PostgreSQL: `users` table (credentials only), product prices and stock at checkout.

**Demonstration.**
1. Log in and add three products to the cart.
2. In `redis-cli`: `KEYS session:*`, `GET session:<id>`, `HGETALL cart:<userId>`, `TTL session:<id>` (about 1800 s), `OBJECT ENCODING cart:<userId>` (`listpack`).
3. Click around and run `TTL` again: the expiry is reset.
4. Set `EXPIRE session:<id> 5`, wait, refresh the page: the customer is logged out with no cleanup job.

**What it reflects.** In-memory data structures with built-in expiry are the right home for hot, short-lived records. Report section 4.1 (lifecycle and encodings) and experiments E1, E2, E6: a Redis update took 22 µs against 1.9 ms for a durable PostgreSQL commit, a session Hash used about 302 bytes in `listpack`, and expired keys were reclaimed within a second without maintenance.

---

## 2. Product page cache

**Why it matters.** The product page is the most visited page and is read far more often than it changes. Building it needs a join (product, category) and aggregates over reviews (average rating, count). Recomputing it for every visitor wastes database work, and under a sale peak it is what saturates the database first.

**How we solve it.** Cache-aside: the API first reads `cache:product:{id}`; on a miss it runs the PostgreSQL query, returns the result and stores it as JSON with a 5-minute expiry. Every write that changes what the page shows (product edit, stock change, new or edited review) deletes the key and increments `cache:product:{id}:generation`, so the next visitor rebuilds it. Each cached copy records the generation it was built for, so a slow rebuild that read the old data just before an edit can never be served afterwards. Redis memory is capped and the least frequently used pages are evicted first, which suits shop traffic where a few products get most views.

**What we use.**
- Redis: `GET`, `SET ... EX 300`, `DEL` on writes, `maxmemory 256mb` with `maxmemory-policy allkeys-lfu`.
- PostgreSQL: join of `products` and `categories`, `AVG(rating)` and `COUNT(*)` over `reviews`.

**Demonstration.**
1. Open a product page with the API timing shown in the browser developer tools: first load from PostgreSQL.
2. Reload: served from Redis, several times faster.
3. As admin, change the price; reload as customer: the new price appears immediately (the edit deleted the cached copy).
4. In `redis-cli`: `TTL cache:product:<id>` and `INFO stats` (keyspace hits and misses).

**What it reflects.** Caching derived data in memory removes repeated query work, and invalidation on write keeps PostgreSQL the source of truth. Report section 4.1 (eviction policies) and experiment E4: a warm cache was 5.4 times faster than the query (26 µs against 142 µs on average), and with memory for only 10% of the products LFU kept a better hit ratio than LRU (0.57 against 0.52).

---

## 3. Product search and its query plan

**Why it matters.** Customers search with a keyword and several filters at once (category, price range, in stock), then sort and page through results. With 10,000 products a full scan on every keystroke is slow; the database must find matching rows through indexes and the plan must stay efficient for every combination of filters.

**How we solve it.** One parameterised SQL query with a composite `WHERE` clause. A trigram GIN index serves `name ILIKE '%keyword%'`, and a B-tree index on `(category_id, price)` serves category and price filters. Every search result page is cached in Redis for 60 seconds under a hash of its filters, so popular searches are served from memory.

**What we use.**
- PostgreSQL: `pg_trgm` extension, GIN and B-tree indexes, join with `inventory`, `ORDER BY ... LIMIT ... OFFSET`, `EXPLAIN (ANALYZE, BUFFERS)`.
- Redis: `cache:search:{hash}` with a short expiry.

**Demonstration.**
1. Search "wireless" in category "Headphones", price 500,000 to 2,000,000 VND, in stock only.
2. In `psql`, run the same query under `EXPLAIN ANALYZE`: a bitmap index scan on the trigram index, a few milliseconds.
3. Drop the index inside a transaction (`BEGIN; DROP INDEX ...; EXPLAIN ANALYZE ...; ROLLBACK;`): a sequential scan, many times slower, and the index is back after the rollback.

**What it reflects.** The planner chooses access paths from indexes and statistics; the right index changes the plan and the cost. Report sections on Query Processing and Indexing (teammates), and query types d, e and f of the assignment.

---

## 4. Checkout as one transaction

**Why it matters.** A checkout touches four tables: it creates the order and its items, decrements stock for every product and records the payment. If any step fails halfway (payment declined, one product just sold out, server crash), a partial result would mean an order without payment or stock taken for nothing. Money and stock must be all-or-nothing.

**How we solve it.** The whole checkout is one PostgreSQL transaction:
1. `BEGIN`.
2. Lock the inventory rows of the cart's products with `SELECT ... FOR UPDATE`, always in product ID order so two checkouts can never deadlock.
3. Check stock, insert `orders` and `order_items`, decrement `inventory` (the `CHECK (stock >= 0)` constraint is a last safety net).
4. Record the simulated payment; if it fails, `ROLLBACK` and nothing remains.
5. `COMMIT`. Only after the commit does the API update Redis (best-seller ranking, clearing the cart), so Redis never reflects an order that does not exist.

Cancelling a pending order is also one transaction: status change and stock return together.

**What we use.**
- PostgreSQL: `BEGIN`/`COMMIT`/`ROLLBACK`, row locks (`SELECT ... FOR UPDATE`), `CHECK` constraints, foreign keys, WAL for durability of the commit.
- Redis: post-commit side effects only. Redis `MULTI`/`EXEC` is atomic but has no rollback, which is why money never goes through it.

**Demonstration.**
1. Turn on the simulated payment failure (a request flag available in the demo environment) and check out.
2. The customer sees "payment failed"; in `psql`, the order count, the order items and the stock are unchanged.
3. Check out normally: one order, its items, a payment and decremented stock appear together.
4. Cancel the order: the stock comes back in the same instant as the status change.

**What it reflects.** Atomicity and consistency of ACID transactions, and why the system of record for money is the relational database. Report sections on Transaction (teammate) and 4.1 (WAL and durability).

---

## 5. Flash sale without overselling

**Why it matters.** A flash sale puts, for example, 50 discounted units on sale at 20:00, and hundreds of customers press "Buy" in the same second. The classic bug is read-then-write: two requests both read "1 left", both decide to sell and the shop sells 51 units it does not have.

**How we solve it.** Two correct implementations, plus the naive one kept only for the demonstration:

| Mode | How it works | Guarantee |
|---|---|---|
| Naive (demo only) | `SELECT remaining FROM flash_sales` then, in application code, `UPDATE flash_sales SET remaining = <value - 1>` | None: concurrent requests read the same value and oversell |
| PostgreSQL | One statement: `UPDATE flash_sales SET remaining = remaining - 1 WHERE id = $1 AND remaining > 0 RETURNING ...` inside the order transaction; the row lock makes concurrent buyers wait their turn | Exactly the available units are sold |
| Redis gate | `DECR flash:{saleId}:stock` first; a buyer who gets a negative value is refused immediately (and the counter is restored); only winners go on to the PostgreSQL order transaction | Exactly the available units are sold, and losers never reach the database |

The lab (scenario 11) adds the same read-then-write purchase run under other guarantees:

| Mode | How it works | Result (100 buyers, 20 units) |
|---|---|---|
| `repeatable-read`, `serializable` | Naive code inside `BEGIN ISOLATION LEVEL ...`; the second writer of the row gets `40001` and the whole transaction is retried | Exactly 20 sold, a few retries |
| `for-update` | `SELECT ... FOR UPDATE` before deciding (pessimistic) | Exactly 20 sold, buyers wait in line (slowest correct mode) |
| `nowait` | `SELECT ... FOR UPDATE NOWAIT`: a locked row raises `55P03` and the buyer is told "busy" | Never oversells, but most buyers are refused although units remain |
| `redis-watch` | `WATCH` the counter, `GET`, then `MULTI DECR EXEC`; `EXEC` fails when another buyer changed it, and the buyer retries | Exactly 20 sold, many retries (optimistic) |

**Keeping the Redis gate consistent with PostgreSQL.** The Redis counter and `flash_sales.remaining` live in two systems, so no transaction covers both, and two cases make them differ:
- a purchase in the PostgreSQL mode does not touch the Redis counter, so the counter stays above the real number of units;
- an API process that stops between the gate's `DECR` and the `COMMIT` leaves the counter one unit short, so the gate refuses a unit that PostgreSQL still has.

After every committed purchase the API therefore copies the `remaining` value returned by `UPDATE ... RETURNING remaining` onto the counter (`SET ... XX KEEPTTL`). The copy is safe even when it overstates the units, for example when two commits write their values in the opposite order: the extra buyers pass the gate, but the conditional `UPDATE` in PostgreSQL refuses them, so the shop never oversells and at most a few more requests reach the database. PostgreSQL remains the system of record; Redis only filters the load. One case stays open: if the interrupted purchase was the last one of the sale, no later commit repairs the counter and the sale sells one unit fewer.

**What we use.**
- PostgreSQL: row-level locking on `UPDATE`, MVCC (readers are not blocked), a conditional update with `RETURNING`.
- Redis: single-threaded atomic `DECR` (or a short Lua script), so no two buyers can see the same counter value.

**Demonstration.**
1. The admin creates a flash sale with 50 units.
2. A script sends 200 simultaneous purchase requests, once per mode.
3. `pnpm --filter @bk-mart/api demo:flash-sale` runs every mode and prints one table. Results: naive mode sells more than 50 (oversold); the PostgreSQL mode and the Redis gate each create exactly 50 orders and refuse 150; the Redis gate refuses losers faster because they never wait for a database lock.

**What it reflects.** Race conditions, lost updates and how locking and atomic operations prevent them. Report section on Concurrency Control (teammate); for Redis, the single-threaded execution model of section 4.1.

---

## 6. Best-seller ranking

**Why it matters.** The home page shows the top 10 best sellers, and product pages show "rank #N in the shop". The ranking changes with every order and is read on every home page visit. Computing it in SQL means aggregating all order items, and computing the rank of one product means counting every product above it.

**How we solve it.** A Redis Sorted Set `bestsellers` holds product ID to units sold. After each committed checkout the API runs `ZINCRBY` for every item; the home page reads `ZREVRANGE 0 9 WITHSCORES` and a product's rank is `ZREVRANK`. Because it is derived data, an admin command can rebuild it at any time from PostgreSQL with `SUM(quantity) ... GROUP BY product_id`.

**What we use.**
- Redis: Sorted Set (`ZINCRBY`, `ZREVRANGE`, `ZREVRANK`), a skiplist with O(log n) updates and rank queries.
- PostgreSQL: aggregate query over `order_items` as the source for the rebuild.

**Demonstration.**
1. Show the home page top 10.
2. Buy several units of the product in 11th place: it enters the top 10 on the next refresh.
3. In `psql`, run the equivalent rank query (`SELECT count(*) FROM ... WHERE units_sold > ...`) and compare its time with `ZREVRANK` in `redis-cli`.

**What it reflects.** Choosing the data structure that matches the question. Report section 4.1 and experiment E5: the rank of a product took 21.7 µs with `ZREVRANK` against 15.9 ms with a PostgreSQL `count(*)` over one million products.

---

## 7. Checkout rate limiting

**Why it matters.** Bots and double-clicks can fire many checkout requests per second, each of which opens a transaction and locks stock rows. Limiting each customer to 5 checkout attempts per minute protects the database during peaks.

**How we solve it.** A fixed-window counter in Redis: `INCR rate:checkout:{userId}:{minute}` and `EXPIRE ... 60 NX` in one `MULTI`. If the counter exceeds 5, the API answers "too many attempts, try again in N seconds" before touching PostgreSQL. Old windows delete themselves.

**What we use.**
- Redis: `INCR` (atomic), `EXPIRE NX`, `MULTI`/`EXEC`.

**Demonstration.** Click "Place order" 6 times within a minute: the sixth attempt is refused immediately; `GET rate:checkout:<userId>:<minute>` shows 6 and `TTL` shows the remaining seconds.

**What it reflects.** Atomic counters with automatic expiry, which a relational table could only emulate with an upsert per request plus a cleanup job. Experiment E5: 77.9 µs per check in Redis against 1.9 ms for a durable PostgreSQL upsert.

---

## 8. Stock updates and table bloat

**Why it matters.** Stock changes with every order and every admin adjustment. In PostgreSQL an `UPDATE` never overwrites a row: it writes a new version and leaves the old one as a dead tuple. A frequently updated table grows until VACUUM reclaims the space, and updates also have to touch every index.

**How we solve it.** Stock lives in its own narrow table `inventory` instead of a column of the wide `products` table, so each update copies a small row. The table uses `fillfactor = 70`, which leaves free space in every page so updates can stay in the same page as HOT (heap-only tuple) updates that need no new index entries. Autovacuum stays on with default thresholds.

**What we use.**
- PostgreSQL: MVCC row versions, `fillfactor`, HOT updates, autovacuum; `pg_stat_user_tables` (`n_dead_tup`, `n_tup_hot_upd`) and `pgstattuple` to observe them.

**Demonstration.**
1. Run a burst of orders (the flash-sale script from scenario 5 is enough).
2. In `psql`: `SELECT n_tup_upd, n_tup_hot_upd, n_dead_tup FROM pg_stat_user_tables WHERE relname = 'inventory'` shows a high share of HOT updates and the dead tuples created.
3. Run `VACUUM inventory` and query again: dead tuples are gone and the space is reusable.

**What it reflects.** The storage cost of MVCC and how schema design limits it. Report section 4.1 (deletion and space reclamation) and experiment E6: two full updates tripled a table, plain VACUUM did not shrink it, and fillfactor 70 raised HOT updates from 0.14% to 45%.

---

## 9. Durability: what may be lost

**Why it matters.** Not all data deserves the same protection. Losing a paid order is unacceptable; losing the last second of a cart or a rate-limit counter after a crash is harmless. Paying full durability for everything wastes performance, paying it for nothing loses money.

**How we solve it.** Each system is configured for the data it holds:

| Data | Store | Setting | Loss window on crash |
|---|---|---|---|
| Orders, payments, stock | PostgreSQL | `synchronous_commit = on` (default), WAL flushed at every commit | None once the customer sees "order placed" |
| Carts, rankings, counters | Redis | `appendonly yes`, `appendfsync everysec` | At most about one second |
| Sessions, cached pages | Redis | Same file, but losing them only means logging in again or one slower page | Acceptable |

**What we use.**
- PostgreSQL: write-ahead log, group commit, checkpoints, crash recovery.
- Redis: append-only file (multi-part AOF) with an RDB preamble, `appendfsync everysec`.

**Demonstration.**
1. Place an order, then `docker kill` the PostgreSQL container and start it again: the order is there (recovered from the WAL).
2. Add to cart, `docker kill` the Redis container and start it again: the cart is there (replayed from the AOF).

**What it reflects.** Durability as a per-data decision. Report section 4.1 (durability) and experiment E3: with every write flushed, PostgreSQL handled 4,468 writes/s against 2,376 for Redis with `appendfsync always`, while `everysec` gave Redis 181,818 writes/s at the price of a one-second loss window.

---

## 10. Read replica and failover

**Why it matters.** Browsing (search, product pages) is most of the shop's database load, and a single database server is also a single point of failure. Reads should be spread out, and the shop should survive losing a cache server.

**How we solve it.** A PostgreSQL streaming replica receives the primary's WAL continuously. Product search reads from the replica; product pages that miss the cache, and anything a customer has just written (their own orders, the checkout itself), read from the primary, so an admin's edit and a customer's own writes are visible at once. Redis has a replica too (`redis-replica`, read-only). If Redis is down, the API does not wait for it: product pages, search and best sellers are built from PostgreSQL, while signing in and the signed-in pages (cart, checkout, orders) answer 503 or 401 until Redis returns.

**What we use.**
- PostgreSQL: streaming replication, hot standby (read-only queries on the replica), `pg_stat_replication`.
- Redis: master-replica replication (`REPLICAOF`), `INFO replication`.

**Demonstration.**
1. As admin, create a product; within milliseconds it is visible in a search served by the replica. `pg_stat_replication` shows the replay lag.
2. Try a write directly on the replica in `psql`: refused (`cannot execute INSERT in a read-only transaction`).
3. Stop the Redis replica, then the Redis primary (`docker stop bk-mart-redis-1`): browsing keeps working (pages built from PostgreSQL, no best-seller rank), signing in answers 503 and the cart 401. Start Redis again: the existing sessions and carts are back, replayed from the AOF.

**What it reflects.** Scaling reads through replication, the consistency trade-off of reading from a replica, and graceful degradation. Report sections 4.6 and 6.5: the replica stayed within 15 ms of the primary under load, and synchronous replication would cost about 10% of throughput.

---

## 11. Concurrency lab: isolation levels and lock options

**Why it matters.** The same shop code can be correct or wrong depending on the isolation level and the lock it asks for, and the correct options differ in cost: waiting, failing fast or retrying. Showing them side by side on real shop actions makes the differences visible during the application demo.

**How we solve it.** The admin page *Concurrency lab* (`POST /admin/lab/...`, disabled in production) runs three races on demo data and shows the result of each option in a table:

| Race | Shop action | Options compared | Expected result |
|---|---|---|---|
| Flash sale purchase | Many buyers press "Buy" at once (scenario 5) | All buy modes of scenario 5 | Read Committed oversells; every other mode sells exactly the units, at the cost shown in the waiting time, retries or "busy" refusals |
| Flash sale creation (write skew) | Several admins create a sale for the same product and time window at once, each for 40% of the stock; the rule is that unsold units on sale may never exceed the stock | `read-committed`, `repeatable-read`, `serializable` | Read Committed and Repeatable Read both accept all sales (each transaction checks a sum that the other's insert changes, but no row is written twice); only Serializable (SSI) aborts the conflicting ones with `40001`, and after the retry they are refused: 2 sales |
| Warehouse order picking | Pickers each take the oldest paid order and ship it, holding the row while packing | `FOR UPDATE`, `FOR UPDATE NOWAIT`, `FOR UPDATE SKIP LOCKED` | `FOR UPDATE`: all pickers queue behind the same row and work one after another; `NOWAIT`: one picker works, the others are turned away at once; `SKIP LOCKED`: each picker gets a different order and they all work in parallel |

**What we use.**
- PostgreSQL: `BEGIN ISOLATION LEVEL ...`, serialization failures (`40001`) and retry, Serializable Snapshot Isolation, `FOR UPDATE` with `NOWAIT` and `SKIP LOCKED` (`55P03`).
- Redis: `WATCH`/`MULTI`/`EXEC` optimistic transactions on a dedicated connection.

**Demonstration.** Open *Admin > Concurrency lab*, run each race with every option and compare the rows of the table. Real flash sales are created under Serializable, so the write skew of the second race cannot happen in the shop itself.

**What it reflects.** The isolation level table and the lock modes of the report sections on Transaction and Concurrency Control, measured on the application instead of described.
