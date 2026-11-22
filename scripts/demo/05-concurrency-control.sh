#!/usr/bin/env bash
# Demo 05: Concurrency Control (report Section 3.5, experiments C1 to C3 of Section 5.6).
#   C1 lost update: 100 buyers race for 20 flash-sale units in each purchase mode of the Concurrency Lab
#      (runs the shop's own code through `pnpm --filter @bk-mart/api demo:flash-sale`)
#   C2 write skew: 5 administrators each put 40 of 100 units on sale; at most two sales are valid
#   C3 deadlock: two checkouts lock two products in opposite order, then in product_id order
# C2 and C3 use the scratch tables demo_cc_* and Redis keys demo:*, removed at the end.
source "$(dirname "$0")/lib.sh"
cleanup() {
  redis_drop_demo_keys
  pg -c "DROP TABLE IF EXISTS demo_cc_sales, demo_cc_products;"
}
trap cleanup EXIT

title "05 Concurrency Control"
pg -c "SET client_min_messages = warning; DROP TABLE IF EXISTS demo_cc_sales, demo_cc_products;
CREATE TABLE demo_cc_products (id int PRIMARY KEY, stock int NOT NULL CHECK (stock >= 0));
CREATE TABLE demo_cc_sales (id serial PRIMARY KEY, product_id int NOT NULL, quantity int NOT NULL);"

step "C1. Lost update: 100 buyers press Buy at the same moment for 20 flash-sale units"
note "naive = read the stock, then write it back (Read Committed); the other modes protect the read-decide-write step."
pnpm --silent --filter @bk-mart/api demo:flash-sale 100 20
note "naive oversells; one conditional UPDATE (postgres), row locks (for-update), retries (repeatable-read," \
  "serializable, redis-watch) and the Redis Lua gate (redis) sell exactly 20; nowait refuses instead of waiting."
pause

step "C2. Write skew: 5 administrators each put 40 of the 100 units on sale at the same time"
create_sales() {
  local level=$1
  pg -c "TRUNCATE demo_cc_sales; DELETE FROM demo_cc_products; INSERT INTO demo_cc_products VALUES (1, 100);"
  for admin in 1 2 3 4 5; do
    pg 2>&1 <<SQL | grep -E 'ERROR' | sed "s/^/    admin $admin: /" &
BEGIN ISOLATION LEVEL $level;
SELECT stock FROM demo_cc_products WHERE id = 1 \gset
SELECT coalesce(sum(quantity), 0) AS on_sale FROM demo_cc_sales WHERE product_id = 1 \gset
SELECT pg_sleep(1) \gset
INSERT INTO demo_cc_sales (product_id, quantity) SELECT 1, 40 WHERE :on_sale + 40 <= :stock;
COMMIT;
SQL
  done
  wait
  echo "$level: $(pg_value "SELECT count(*) || ' sales, ' || coalesce(sum(quantity), 0) || ' units on sale for a stock of 100' FROM demo_cc_sales")"
}
note "Each administrator reads the stock and the units already on sale, checks the rule, then inserts a sale."
create_sales "READ COMMITTED"
create_sales "SERIALIZABLE"
note "Read Committed lets every check pass on the same old snapshot. Serializable aborts the transactions whose" \
  "reads were changed by another commit; the shop retries them, so at most two sales of 40 units can succeed."
echo
redis MSET demo:cc:stock 100 demo:cc:on_sale 0 > /dev/null
for admin in 1 2 3 4 5; do
  redis EVAL "local stock = tonumber(redis.call('GET', KEYS[1])) local on_sale = tonumber(redis.call('GET', KEYS[2]))
    if on_sale + 40 <= stock then redis.call('INCRBY', KEYS[2], 40) return 'created' end return 'refused'" 2 demo:cc:stock demo:cc:on_sale |
    sed "s/^/    Redis Lua, admin $admin: /" &
done
wait
echo "Redis Lua script: $(redis GET demo:cc:on_sale) units on sale for a stock of 100"
note "A Lua script runs as one command, so the check and the write cannot interleave."
pause

step "C3. Deadlock: two checkouts lock products 1 and 2 in opposite order"
checkout() {
  local name=$1 first=$2 second=$3
  pg 2>&1 <<SQL | grep -E 'ERROR|DETAIL|COMMIT|ROLLBACK' | sed "s/^/    $name: /"
\set QUIET off
BEGIN;
UPDATE demo_cc_products SET stock = stock - 1 WHERE id = $first;
SELECT pg_sleep(1) \gset
UPDATE demo_cc_products SET stock = stock - 1 WHERE id = $second;
COMMIT;
SQL
}
pg -c "DELETE FROM demo_cc_products; INSERT INTO demo_cc_products VALUES (1, 10), (2, 10);"
checkout "checkout A (1 then 2)" 1 2 &
checkout "checkout B (2 then 1)" 2 1 &
wait
pg -c "SELECT id AS product, stock FROM demo_cc_products ORDER BY id;"
note "PostgreSQL detects the cycle after deadlock_timeout ($(pg_value "SHOW deadlock_timeout")) and aborts one transaction."
echo
note "The shop locks inventory rows in product_id order (SELECT ... ORDER BY product_id FOR UPDATE):"
pg -c "UPDATE demo_cc_products SET stock = 10;"
checkout "checkout A (1 then 2)" 1 2 &
checkout "checkout B (1 then 2)" 1 2 &
wait
pg -c "SELECT id AS product, stock FROM demo_cc_products ORDER BY id;"
note "Both commit: the second checkout waits for the first instead of forming a cycle."
