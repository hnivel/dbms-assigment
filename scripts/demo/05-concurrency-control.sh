#!/usr/bin/env bash
# Demo 05: Concurrency Control (report Section 3.5, experiments C1 to C3 of Section 5.6).
#   C1 lost update: 100 buyers race for 20 flash-sale units with read-then-write, a conditional UPDATE,
#      FOR UPDATE, Serializable with retries, Redis GET then SET, and a Redis Lua script
#   C2 write skew: 5 administrators each put 40 of 100 units on sale; at most two sales are valid
#   C3 deadlock: two checkouts lock two products in opposite order, then in product_id order
# All steps use the scratch tables demo_cc_* and Redis keys demo:*, removed at the end.
source "$(dirname "$0")/lib.sh"
cleanup() {
  redis_drop_demo_keys
  pg -c "DROP TABLE IF EXISTS demo_cc_sales, demo_cc_products, demo_cc_orders;"
}
trap cleanup EXIT

title "05 Concurrency Control"
pg -c "SET client_min_messages = warning; DROP TABLE IF EXISTS demo_cc_sales, demo_cc_products, demo_cc_orders;
CREATE TABLE demo_cc_products (id int PRIMARY KEY, stock int NOT NULL CHECK (stock >= 0));
CREATE TABLE demo_cc_orders (id serial PRIMARY KEY);
CREATE TABLE demo_cc_sales (id serial PRIMARY KEY, product_id int NOT NULL, quantity int NOT NULL);"

step "C1. Lost update: 100 buyers press Buy at the same moment for 20 flash-sale units"
# One docker exec starts the 100 buyers inside the container, so they really run at the same time.
# A buyer whose transaction fails (serialization failure) tries again, at most 50 times.
postgres_race() {
  local mode=$1 sql=$2 result
  pg -c "TRUNCATE demo_cc_orders; DELETE FROM demo_cc_products; INSERT INTO demo_cc_products VALUES (1, 20);"
  result=$(docker compose exec -T -e SQL="$sql" postgres sh -c '
    for buyer in $(seq 1 100); do
      ( retries=0
        until echo "$SQL" | psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X -q -v ON_ERROR_STOP=1 > /dev/null 2>&1; do
          retries=$((retries + 1)); [ $retries -ge 50 ] && break
        done
        echo $retries ) &
    done
    wait' | awk '{sum += $1} END {print sum + 0}')
  report_race "$mode" "$(pg_value "SELECT count(*) FROM demo_cc_orders")" "$result"
}
redis_race() {
  local mode=$1 buyer=$2
  redis MSET demo:cc:stock 20 demo:cc:sold 0 > /dev/null
  docker compose exec -T -e BUYER="$buyer" redis sh -c 'for buyer in $(seq 1 100); do sh -c "$BUYER" & done; wait'
  report_race "$mode" "$(redis GET demo:cc:sold)" 0
}
report_race() {
  local sold=$2
  printf '    %-34s sold %3d  oversold %3d  retries %3d\n' "$1" "$sold" $(( sold > 20 ? sold - 20 : 0 )) "$3"
}
read_then_write="SELECT stock AS s FROM demo_cc_products WHERE id = 1 \gset
SELECT pg_sleep(0.005) \gset
UPDATE demo_cc_products SET stock = :s - 1 WHERE id = 1 AND :s > 0;
INSERT INTO demo_cc_orders SELECT WHERE :s > 0;
COMMIT;"
note "Each buyer reads the stock, works 5 ms, then writes the new stock and an order."
postgres_race "PostgreSQL read-then-write (RC)" "BEGIN; $read_then_write"
postgres_race "PostgreSQL conditional UPDATE" "WITH sold AS (UPDATE demo_cc_products SET stock = stock - 1 WHERE id = 1 AND stock > 0 RETURNING 1)
INSERT INTO demo_cc_orders SELECT FROM sold;"
postgres_race "PostgreSQL SELECT ... FOR UPDATE" "BEGIN; ${read_then_write/\\gset/FOR UPDATE \\gset}"
postgres_race "PostgreSQL Serializable + retry" "BEGIN ISOLATION LEVEL SERIALIZABLE; $read_then_write"
redis_race "Redis GET, then SET" 's=$(redis-cli GET demo:cc:stock); sleep 0.005
  if [ "$s" -gt 0 ]; then redis-cli SET demo:cc:stock $((s - 1)) > /dev/null; redis-cli INCR demo:cc:sold > /dev/null; fi'
redis_race "Redis Lua script" "redis-cli EVAL \"if tonumber(redis.call('GET', KEYS[1])) > 0 then redis.call('DECR', KEYS[1])
  redis.call('INCR', KEYS[2]) end\" 2 demo:cc:stock demo:cc:sold > /dev/null"
note "Read-then-write oversells in both systems: buyers decide on a stock value that is already out of date." \
  "One atomic step (conditional UPDATE, Lua script), a row lock or a retried Serializable transaction sells exactly 20."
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
