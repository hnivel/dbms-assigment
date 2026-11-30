#!/usr/bin/env bash
# Demo 04: Transaction (report Section 3.4, experiments T1 and T2 of Section 5.5).
#   T1 atomicity of a failed checkout: PostgreSQL rollback and savepoint, Redis MULTI/EXEC keeps partial effects
#   T2 isolation: dirty and non-repeatable reads at each PostgreSQL level; Redis WATCH aborts on a concurrent change
# Same data as the report: product 1 has 5 units, product 2 has 1 unit, customer 7 buys 2 of each.
# Uses the scratch tables demo_tx_* and Redis keys demo:*, removed at the end.
source "$(dirname "$0")/lib.sh"
cleanup() {
  redis_drop_demo_keys
  pg -c "DROP TABLE IF EXISTS demo_tx_order_items, demo_tx_orders, demo_tx_products;"
}
trap cleanup EXIT

reset() {
  pg -c "TRUNCATE demo_tx_order_items, demo_tx_orders RESTART IDENTITY CASCADE;
UPDATE demo_tx_products SET price = 10 * id, stock = CASE id WHEN 1 THEN 5 ELSE 1 END;"
}
state() { pg -c "SELECT id AS product, price, stock FROM demo_tx_products ORDER BY id;" -c "SELECT count(*) AS orders, (SELECT count(*) FROM demo_tx_order_items) AS order_items FROM demo_tx_orders;"; }

title "04 Transaction"
pg -c "SET client_min_messages = warning; DROP TABLE IF EXISTS demo_tx_order_items, demo_tx_orders, demo_tx_products;
CREATE TABLE demo_tx_products (id int PRIMARY KEY, price numeric NOT NULL, stock int NOT NULL CHECK (stock >= 0));
CREATE TABLE demo_tx_orders (id serial PRIMARY KEY, customer_id int NOT NULL);
CREATE TABLE demo_tx_order_items (order_id int REFERENCES demo_tx_orders, product_id int REFERENCES demo_tx_products, quantity int);
INSERT INTO demo_tx_products VALUES (1, 10, 5), (2, 20, 1);"

step "T1. PostgreSQL: the second stock update violates CHECK (stock >= 0), so the whole checkout rolls back"
reset
pg_echo -v QUIET=off 2>&1 <<'SQL'
BEGIN;
INSERT INTO demo_tx_orders (customer_id) VALUES (7);
INSERT INTO demo_tx_order_items VALUES (currval('demo_tx_orders_id_seq'), 1, 2), (currval('demo_tx_orders_id_seq'), 2, 2);
UPDATE demo_tx_products SET stock = stock - 2 WHERE id = 1;
UPDATE demo_tx_products SET stock = stock - 2 WHERE id = 2;
COMMIT;
SQL
state
note "COMMIT of a failed transaction becomes ROLLBACK: no order, no item, stock unchanged."
pause

step "T1. PostgreSQL with a savepoint: only the failed part is undone"
reset
pg_echo -v QUIET=off 2>&1 <<'SQL'
BEGIN;
INSERT INTO demo_tx_orders (customer_id) VALUES (7);
INSERT INTO demo_tx_order_items VALUES (currval('demo_tx_orders_id_seq'), 1, 2);
UPDATE demo_tx_products SET stock = stock - 2 WHERE id = 1;
SAVEPOINT before_product_2;
INSERT INTO demo_tx_order_items VALUES (currval('demo_tx_orders_id_seq'), 2, 2);
UPDATE demo_tx_products SET stock = stock - 2 WHERE id = 2;
ROLLBACK TO SAVEPOINT before_product_2;
COMMIT;
SQL
state
pause

step "T1. Redis MULTI/EXEC: a command that fails at run time does not undo the others"
redis MSET demo:tx:stock:1 5 demo:tx:stock:2 1 demo:tx:customer:7 "Nguyen Van A" > /dev/null
commands=(MULTI "DECRBY demo:tx:stock:1 2" "RPUSH demo:tx:order:1 product-1x2 product-2x2"
  "HINCRBY demo:tx:customer:7 orders 1" "DECRBY demo:tx:stock:2 2" EXEC)
printf '    > %s\n' "${commands[@]}"
printf '%s\n' "${commands[@]}" | redis 2>&1 | sed 's/^/    reply: /'
echo "stock 1 = $(redis GET demo:tx:stock:1), stock 2 = $(redis GET demo:tx:stock:2), order items = $(redis LLEN demo:tx:order:1)"
note "The WRONGTYPE error is reported, the other three commands stay applied, and Redis has no CHECK: stock 2 is negative."
echo
note "A command rejected while queuing (wrong number of arguments) discards the whole transaction:"
printf '%s\n' MULTI "DECRBY demo:tx:stock:1 2" "DECRBY demo:tx:stock:1" EXEC | redis 2>&1 | sed 's/^/    reply: /'
echo "stock 1 = $(redis GET demo:tx:stock:1) (unchanged)"
pause

step "T2. Isolation: session A reads the price twice while session B changes it"
isolation_case() {
  local level=$1 writer=$2
  reset
  pg 2>&1 <<SQL &
BEGIN ISOLATION LEVEL $level;
SELECT price AS first FROM demo_tx_products WHERE id = 1 \gset
SELECT pg_sleep(2) \gset
SELECT price AS second FROM demo_tx_products WHERE id = 1 \gset
COMMIT;
\echo '    $level: A reads' :first 'then' :second
SQL
  sleep 1
  pg -c "$writer" > /dev/null
  wait
}
note "Case 1, dirty read: B sets the price to 99 and rolls back 2 s later."
isolation_case "READ UNCOMMITTED" "BEGIN; UPDATE demo_tx_products SET price = 99 WHERE id = 1; SELECT pg_sleep(2); ROLLBACK;"
note "Case 2, non-repeatable read: B commits a price of 12 between the two reads of A."
for level in "READ COMMITTED" "REPEATABLE READ" "SERIALIZABLE"; do
  isolation_case "$level" "UPDATE demo_tx_products SET price = 12 WHERE id = 1;"
done
note "PostgreSQL never shows uncommitted data; Repeatable Read and Serializable keep the snapshot of the first read."
pause

step "T2. Redis: commands run one at a time; WATCH makes EXEC fail if the key changed meanwhile"
redis SET demo:tx:stock:1 5 > /dev/null
( printf '%s\n' "WATCH demo:tx:stock:1"; sleep 1.5; printf '%s\n' MULTI "DECRBY demo:tx:stock:1 2" EXEC ) | redis | sed 's/^/    A: /' &
sleep 0.7
echo "    B: SET demo:tx:stock:1 3 -> $(redis SET demo:tx:stock:1 3)"
wait
echo "stock 1 = $(redis GET demo:tx:stock:1): the empty EXEC reply (nil) means A's transaction was not applied"
