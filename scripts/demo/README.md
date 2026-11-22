# Database demonstration

Live, shortened versions of the experiments in chapter 5 of the report, run against the shop's own databases. Each script pauses after every step so it can be presented; each step is labelled with the experiment it repeats.

```bash
pnpm db:up                                   # PostgreSQL primary and standby, Redis master and replica
bash scripts/demo/01-data-storage-management.sh
DEMO_NO_PAUSE=1 bash scripts/demo/02-indexing.sh   # run without pausing
```

| Script                            | Topic (report)                       | What it demonstrates                                                                                                                                                                                                                                                                       |
| --------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `01-data-storage-management.sh` | Data Storage & Management (3.1, 5.2) | E1 footprint and encoding of 10,000 sessions; E2 durable commit against a Redis write; E3 cost of `synchronous_commit` and `appendfsync`; E4 product-detail cache and LFU eviction; E5 rank of one product and checkout rate limiting; E6 dead row versions, `VACUUM` and key expiry |
| `02-indexing.sh`                | Indexing (3.2, 5.3)                  | E1 point lookup (no index, hash, B-tree); E2 composite index removes the sort; E3 order history; E4 search with `ILIKE`, trigram GIN and full-text GIN; E5 top 10 by sales and the Redis Sorted Set; E6 write and space cost of indexes                                                  |
| `03-query-processing.sh`        | Query Processing (3.3, 5.4)          | Q1 to Q7 in both systems (Redis Query Engine for Q2), plans of joins, aggregates and subqueries, materialized view against a precomputed Redis Hash, plan reuse                                                                                                                            |
| `04-transaction.sh`             | Transaction (3.4, 5.5)               | T1 rollback, savepoint and Redis partial `EXEC`; T2 reads at each isolation level and `WATCH`; T3 acknowledged writes lost after `SIGKILL`                                                                                                                                           |
| `05-concurrency-control.sh` | Concurrency Control (3.5, 5.6) | C1 100 buyers for 20 units with read-then-write, conditional `UPDATE`, `FOR UPDATE`, Serializable with retries, Redis `GET`/`SET` and a Lua script; C2 write skew under Read Committed, Serializable and a Lua script; C3 deadlock and locking in `product_id` order |
| `06-scalability.sh` | Scalability (3.6, 5.7) | S1 a stale read on the standby while replay is paused, standby lag under write load with async against sync replication, manual failover with `pg_promote()`; a Redis replica serving old data when its link is down (`replica-serve-stale-data`); S2 Redis Cluster slots, `MOVED`, `CROSSSLOT`, hash tags and automatic failover |

Notes:

- The scripts change no shop data. They work on scratch tables (`demo_*`) and Redis keys (`demo:*`), restore every setting they change and clean up on exit, even after Ctrl+C.
- The seed catalogue is small, so `02-indexing.sh` builds its own 300,000-row tables; the other scripts use the seed data.
- T3 in `04-transaction.sh` kills throwaway containers (`bkmart-demo-durability-*`), never the shop's databases.
- Numbers differ from the report (other machine, smaller data); the direction of every comparison is the same. One exception: on a native Linux host a killed Redis with `appendfsync everysec` loses nothing, because the AOF is already in the operating system's page cache.
- Redis times come from `INFO commandstats` (server-side microseconds per call); PostgreSQL times come from `EXPLAIN ANALYZE` or from timing inside the server.

## Preliminary results

One run of every script on 22 November 2026, on the development laptop, after resetting the databases to the seed data (`docker compose down -v`, `pnpm db:up`, `pnpm db:migrate`, `pnpm db:seed`), with `DEMO_NO_PAUSE=1`. Times below 100 µs and memory deltas vary between runs; compare the order of magnitude, not the exact value.

### 01 Data Storage & Management

| Test | PostgreSQL | Redis | Conclusion |
| ---- | ---------- | ----- | ---------- |
| E1 | 10,000 sessions: 1,184 kB (table + primary key) | 2,611 kB; one Hash is a 139-byte `listpack` | PostgreSQL stores the same sessions in less space |
| E2 | 3,274 µs per update and commit | 1.59 µs per `HSET` | A durable commit waits for the WAL flush; Redis stays in memory |
| E3 | `synchronous_commit = off`: 9 µs per commit | `everysec` 43,478 SET/s; `always` 258 SET/s | Durability costs one disk flush per write in both systems |
| E4 | Product-detail query 0.141 ms | `GET` of the cached JSON 4 µs; policy `allkeys-lfu` | The cache answers about 35 times faster |
| E5 | Rank of the top product by aggregation 0.868 ms | `ZREVRANK` 4 µs, same rank (1); 6th checkout in a minute refused | The Sorted Set holds the rank; `INCR` + `EXPIRE NX` limits the rate |
| E6 | Full-table update: 10,181 dead rows, 0 after `VACUUM` | Key with a 3 s TTL gone after 4 s, no cleanup job | MVCC needs VACUUM; Redis expiry is built in |

### 02 Indexing (scratch tables of 300,000 products and 500,000 orders)

| Test | Without index | With index |
| ---- | ------------- | ---------- |
| E1 | Parallel seq scan 15.213 ms | Hash index 0.084 ms; B-tree 0.083 ms |
| E2 | Seq scan + sort 18.438 ms | B-tree `(category_id, price)` 0.148 ms, no Sort node |
| E3 | Seq scan + sort 15.444 ms | B-tree `(customer_id)` 0.326 ms with a sort; `(customer_id, created_at DESC)` 0.115 ms |
| E4 | `ILIKE '%wireless headphones%'` 74.525 ms | Trigram GIN 41.422 ms; full-text GIN 11.476 ms; rare token with trigram GIN 0.279 ms |
| E5 | Top 10 by sales 25.418 ms | B-tree `(sales_count DESC)` 0.079 ms; Redis `ZRANGE ... REV` 8 µs |
| E6 | Insert 50,000 rows: 164 ms | With 5 indexes: 1,445 ms; indexes take 47 MB for a 23 MB table |

The gain of an index grows with its selectivity: a common search phrase gains 2 to 6 times, a rare token about 270 times.

### 03 Query Processing (seed data: 200 products)

| Query | PostgreSQL | Redis | Conclusion |
| ----- | ---------- | ----- | ---------- |
| Q1 | Index scan on the primary key 0.083 ms | `HGETALL` 7 µs | Both answer a key lookup at once |
| Q2 | Seq scan + sort 0.068 ms (200 rows are cheaper to read than the index) | Query Engine `FT.SEARCH` 355 µs, 14 matches | PostgreSQL is faster for filtered queries |
| Q3 | Live aggregation 0.680 ms | `ZRANGE bestsellers 0 9 REV` 4 µs | Redis wins because the ranking is precomputed |
| Q4 | Nested loops over three index scans 0.142 ms | No joins: one read per order and product | PostgreSQL answers in one statement |
| Q5 | Four-table join with aggregation 1.281 ms | Requires data rolled up in advance | Aggregation belongs to PostgreSQL |
| Q6 | Recomputed 1.220 ms; materialized view 0.023 ms | Precomputed Hash 6 µs | Precomputation makes both systems fast |
| Q7 | `NOT EXISTS` 0.227 ms, `NOT IN` 0.254 ms, `LEFT JOIN` 0.403 ms | Not applicable | `NOT IN` keeps a hashed SubPlan, the others become Anti Joins; on 200 products the times are close |
| Reuse | Sixth execution of a prepared statement: 1 generic plan, 5 custom | Not applicable | The generic plan (`$1`) is no longer planned per call |

### 04 Transaction

| Test | Result |
| ---- | ------ |
| T1 | PostgreSQL: the CHECK violation turns `COMMIT` into `ROLLBACK`; 0 orders, stock unchanged (5 and 1) |
| T1 | PostgreSQL with a savepoint: the order keeps product 1 only; stock 3 and 1 |
| T1 | Redis `MULTI`/`EXEC`: `WRONGTYPE` reported, the other commands applied, stock 2 becomes -1; a queuing error gives `EXECABORT`, nothing applied |
| T2 | Dirty read at Read Uncommitted: A reads 10 then 10 (never 99) |
| T2 | Non-repeatable read: Read Committed 10 then 12; Repeatable Read and Serializable 10 then 10 |
| T2 | Redis `WATCH`: the key changed before `EXEC`, so `EXEC` returned nil and nothing was applied |
| T3 | Acknowledged writes lost after `SIGKILL`: PostgreSQL `on` 0 of 1,049; `off` 937 of 71,358; Redis `everysec` 0 of 92,996; no persistence 111,709 of 111,709 |

### 05 Concurrency Control

C1, 100 buyers for 20 units, each reading the stock, working 5 ms and writing it back:

| Mode | Sold | Oversold | Retries |
| ---- | ---- | -------- | ------- |
| PostgreSQL read-then-write (RC) | 100 | 80 | 0 |
| PostgreSQL conditional `UPDATE` | 20 | 0 | 0 |
| PostgreSQL `SELECT ... FOR UPDATE` | 20 | 0 | 0 |
| PostgreSQL Serializable + retry | 20 | 0 | 86 |
| Redis `GET`, then `SET` | 100 | 80 | 0 |
| Redis Lua script | 20 | 0 | 0 |

| Test | Result |
| ---- | ------ |
| C2 | Read Committed: 5 sales, 200 units on sale for a stock of 100 (write skew) |
| C2 | Serializable: 4 administrators aborted with a serialization failure; 1 sale, 40 units |
| C2 | Redis Lua script: 2 sales created, 3 refused; 80 units |
| C3 | Opposite lock order: one checkout fails with `deadlock detected` after 1 s and rolls back; stock 9 and 9 |
| C3 | Lock order by `product_id`: both checkouts commit; stock 8 and 8 |

### 06 Scalability

| Test | Result |
| ---- | ------ |
| S1 | Replay paused on the standby: the primary returns price 12, the standby still returns 10; after resume the standby returns 12 |
| S1 | pgbench (4 clients, 10 s): asynchronous 460 TPS with the standby 4.7 to 8.7 ms behind; synchronous 401 TPS (about 13% lower) |
| S1 | Throwaway pair: after the primary is killed the standby stays read-only (`cannot execute INSERT`); after `pg_promote()` it accepts the insert |
| Redis | Link to the master cut, master sets price 12: the replica (`master_link_status:down`) still returns 10; with `replica-serve-stale-data no` it answers `MASTERDOWN`; after reconnecting it returns 12 |
| S2 | Six nodes, three masters with slot ranges 0-5460, 5461-10922, 10923-16383; `cart:1`, `cart:2`, `cart:3` fall in slots 1420, 13807 and 9678 |
| S2 | `MSET cart:1 a cart:2 b`: `CROSSSLOT`; `MSET {user:42}:cart a {user:42}:session b`: OK, both in slot 15880 |
| S2 | Master of slot 15880 killed: its replica serves the slot after 7.9 s (`cluster-node-timeout` 5 s), and the write succeeds |

The PostgreSQL steps of 06 use the shop's primary and standby; the failover and every Redis step use throwaway containers (`bkmart-demo-scale-*`). The synchronous throughput varies between runs (earlier runs measured 10% to 39% lower); the loss is always present.
