#!/usr/bin/env bash
# Demo 03: Query Processing (report Section 3.3, queries Q1 to Q7 and plan reuse of Section 5.4).
# Runs on the workload of the report (Appendix C): the generator, seed and scale of the query-dbms
# repository (10,000 products, 5,000 customers, 40,000 orders, 119,961 order items), loaded into the
# shop's containers as a separate PostgreSQL schema demo_qp and Redis keys demo:qp:*.
# The shop's own tables and keys are never touched. Everything is removed at the end.
#   Q1 product lookup by id            Q2 category filter, price range, sort by rating
#   Q3 top 10 best sellers             Q4 five latest orders of one customer with items (joins)
#   Q5 revenue per category            Q6 dashboard: recomputed, materialized view, precomputed Redis Hash
#   Q7 unsold products of a category in three SQL forms, then plan reuse of a prepared statement
# Each step prints the live result, then the value measured in the report (green).
# Live times are one server-side run (EXPLAIN ANALYZE, INFO commandstats); the report gives client-side
# medians of 90 runs, so the values differ but the direction of every comparison is the same.
# Needs python3 on the host (standard library only) to generate the data.
# Query Engine commands pass TIMEOUT 0: the shop's Redis stops a search after 500 ms (search-timeout) and
# then returns partial results, which a slow laptop can reach on the first run.
source "$(dirname "$0")/lib.sh"
workdir=$(mktemp -d)
cleanup() {
  redis FT.DROPINDEX demo:qp:idx:products > /dev/null 2>&1 || true
  redis FT.DROPINDEX demo:qp:idx:product_sales > /dev/null 2>&1 || true
  redis_drop_demo_keys
  pg -c "SET client_min_messages = warning; DROP SCHEMA IF EXISTS demo_qp CASCADE;"
  rm -rf "$workdir"
}
trap cleanup EXIT

report() { printf '\033[0;32m    report (5.4): %s\033[0m\n' "$@"; }
# psql and EXPLAIN ANALYZE inside the schema demo_qp, so the SQL is exactly the SQL of Appendix C.
qp() { pg -c "SET search_path TO demo_qp" "$@"; }
qp_value() { qp -At -c "$1"; }
qp_explain() {
  qp -c "EXPLAIN (ANALYZE, COSTS OFF, BUFFERS OFF) $1" |
    grep -v -E '^\s*(Planning Time|Rows Removed by|Heap Blocks|\(|QUERY PLAN|-+$)'
}
# Calls and server-side microseconds of the commands Q4 sends (ZREVRANGE, HGETALL, GET, HGET), so that
# other clients of the shop's Redis (the running app, health checks) are not counted.
redis_totals() {
  redis INFO commandstats | tr -d '\r' | awk -F'[:,=]' '
    $1 == "cmdstat_zrevrange" || $1 == "cmdstat_hgetall" || $1 == "cmdstat_get" || $1 == "cmdstat_hget" {c += $3; u += $5}
    END {print c + 0, u + 0}'
}
redis_spent() { awk -v b="$1" -v a="$2" 'BEGIN {split(b, x, " "); split(a, y, " "); printf "%d commands, %d us", y[1] - x[1], y[2] - x[2]}'; }

title "03 Query Processing"

step "Load the workload of the report into the shop's containers (schema demo_qp, keys demo:qp:*)"
python3 -I "$(dirname "$0")/qp_workload.py" "$workdir"
pg -c "SET client_min_messages = warning; DROP SCHEMA IF EXISTS demo_qp CASCADE; CREATE SCHEMA demo_qp;"
qp -c "
CREATE TABLE customers (customer_id bigint PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE);
CREATE TABLE products (product_id bigint PRIMARY KEY, name text NOT NULL, category text NOT NULL,
  price numeric(12,2) NOT NULL CHECK (price >= 0), stock integer NOT NULL CHECK (stock >= 0), rating numeric(3,2) NOT NULL);
CREATE TABLE orders (order_id bigint PRIMARY KEY, customer_id bigint NOT NULL REFERENCES customers (customer_id),
  created_at timestamptz NOT NULL, status text NOT NULL, total_amount numeric(14,2) NOT NULL CHECK (total_amount >= 0));
CREATE TABLE order_items (order_item_id bigint PRIMARY KEY, order_id bigint NOT NULL REFERENCES orders (order_id),
  product_id bigint NOT NULL REFERENCES products (product_id), quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0));"
for table in products customers orders order_items; do
  qp -c "\\copy $table FROM pstdin WITH (FORMAT csv, HEADER)" < "$workdir/$table.csv"
done
qp -c "
CREATE INDEX idx_products_category_price_rating ON products (category, price, rating DESC);
CREATE INDEX idx_orders_customer_created ON orders (customer_id, created_at DESC);
CREATE INDEX idx_order_items_order ON order_items (order_id);
CREATE INDEX idx_order_items_product ON order_items (product_id);
CREATE INDEX idx_orders_status ON orders (status);
ANALYZE customers, products, orders, order_items;"
redis --pipe < "$workdir/redis.resp" | tail -n 1
redis FT.CREATE demo:qp:idx:products ON HASH PREFIX 1 demo:qp:product: SCHEMA name TEXT category TAG SORTABLE \
  price NUMERIC SORTABLE stock NUMERIC rating NUMERIC SORTABLE > /dev/null
redis FT.CREATE demo:qp:idx:product_sales ON HASH PREFIX 1 demo:qp:product_sales: SCHEMA category TAG SORTABLE \
  units_sold NUMERIC SORTABLE revenue_cents NUMERIC SORTABLE > /dev/null
for index in demo:qp:idx:products demo:qp:idx:product_sales; do
  until [[ $(redis FT.INFO "$index" | awk 'found {print; exit} /^indexing$/ {found = 1}') == 0 ]]; do sleep 0.2; done
done
echo "PostgreSQL demo_qp: $(qp_value "SELECT format('%s products, %s orders, %s order items', (SELECT count(*) FROM products), (SELECT count(*) FROM orders), (SELECT count(*) FROM order_items))")"
echo "Redis: $(redis FT.INFO demo:qp:idx:products | awk 'found {print; exit} /^num_docs$/ {found = 1}') indexed products, used memory $(redis INFO memory | tr -d '\r' | awk -F: '$1 == "used_memory_human" {print $2}')"
note "Same generator and seed as the report (query-dbms, scale demo); the shop's tables and keys are untouched."
pause

step "Q1. Product lookup by id"
query="SELECT product_id, name, category, price, stock, rating FROM products WHERE product_id = 42;"
echo "$query"
qp_explain "$query" | grep -E 'Scan|Execution Time'
echo "HGETALL demo:qp:product:42: $(redis_time_us HGETALL demo:qp:product:42) us"
note "Both answer a key lookup at once."
report "PostgreSQL 0.118 ms, Redis 0.150 ms: comparable." \
  "Here Redis looks faster because these are server-side times; the report includes the network round trip."
pause

step "Q2. Composite filter: category and price range, sorted by rating"
query="SELECT product_id, name, price, rating FROM products
WHERE category = 'electronics' AND price BETWEEN 100 AND 900 ORDER BY rating DESC LIMIT 10;"
echo "$query"
qp_explain "$query" | grep -E 'Scan|Sort|Execution Time'
search="@category:{electronics} @price:[100 900]"
echo
echo "FT.SEARCH demo:qp:idx:products \"$search\" SORTBY rating DESC LIMIT 0 10"
redis FT.SEARCH demo:qp:idx:products "$search" SORTBY rating DESC LIMIT 0 10 RETURN 1 rating TIMEOUT 0 DIALECT 2 | head -n 1 |
  sed 's/^/    matches: /'
echo "server time: $(redis_time_us FT.SEARCH demo:qp:idx:products "$search" SORTBY rating DESC LIMIT 0 10 RETURN 4 name category price rating TIMEOUT 0 DIALECT 2) us"
echo "FT.EXPLAIN (execution tree of the Query Engine):"
redis FT.EXPLAIN demo:qp:idx:products "$search" DIALECT 2 | sed 's/^/    /'
note "PostgreSQL chose the index from its statistics, then sorts the candidates because the index" \
  "cannot give the rating order across a price range; the Query Engine intersects a TAG and a NUMERIC iterator."
report "PostgreSQL 0.375 ms, Redis Query Engine 0.741 ms: PostgreSQL faster; both sort all 510 candidates."
pause

step "Q3. Top 10 best sellers: live aggregation against the precomputed Sorted Set"
query="SELECT p.product_id, p.name, SUM(oi.quantity) AS units_sold
FROM products AS p JOIN order_items AS oi USING (product_id) JOIN orders AS o USING (order_id)
WHERE o.status <> 'cancelled' GROUP BY p.product_id, p.name ORDER BY units_sold DESC LIMIT 10;"
echo "$query"
qp_explain "$query" | grep -E 'Aggregate|Hash Join|Execution Time'
echo "ZREVRANGE demo:qp:ranking:best_sellers 0 9 WITHSCORES: $(redis_time_us ZREVRANGE demo:qp:ranking:best_sellers 0 9 WITHSCORES) us"
echo "first three, PostgreSQL (product, units): $(qp -At -F ' ' -c "SELECT product_id, units_sold FROM (${query%;}) t LIMIT 3" | paste -sd ',' | sed 's/,/, /g')"
echo "first three, Redis      (product, units): $(redis ZREVRANGE demo:qp:ranking:best_sellers 0 2 WITHSCORES | paste -d ' ' - - | paste -sd ',' | sed 's/,/, /g')"
note "Same ranking; Redis wins because the ranking is updated at every order instead of recomputed at every read."
report "PostgreSQL live aggregation 41.458 ms, Redis 0.138 ms (ids) and 0.306 ms with names: precomputed is faster."
pause

step "Q4. Five latest orders of customer 42 with items and product names"
query="WITH recent AS (
    SELECT order_id, created_at, status FROM orders WHERE customer_id = 42 ORDER BY created_at DESC LIMIT 5)
SELECT r.order_id, r.created_at, r.status, p.name, oi.quantity, oi.unit_price
FROM recent AS r JOIN order_items AS oi USING (order_id) JOIN products AS p USING (product_id)
ORDER BY r.created_at DESC, oi.order_item_id;"
echo "$query"
qp_explain "$query" | grep -E 'Scan|Join|Nested Loop|Execution Time'
echo "rows: $(qp_value "SELECT count(*) FROM (${query%;}) t")"
echo
echo "Redis: three dependent phases, assembled by the application"
before=$(redis_totals)
orders=$(redis ZREVRANGE demo:qp:customer_orders:42 0 4 | tr -d '\r')
echo "    1. ZREVRANGE demo:qp:customer_orders:42 0 4 -> orders $(echo $orders)"
items=$(for o in $orders; do printf 'HGETALL demo:qp:order:%s\nGET demo:qp:order_items:%s\n' "$o" "$o"; done | redis)
products=$(grep -o '"product_id":"[0-9]*"' <<< "$items" | grep -o '[0-9]*' | sort -un)
echo "    2. HGETALL + GET for each order -> $(grep -o '"order_item_id"' <<< "$items" | wc -l) items"
printf 'HGET demo:qp:product:%s name\n' $products | redis > /dev/null
echo "    3. HGET name for each product -> $(wc -w <<< "$products") names"
echo "    total: $(redis_spent "$before" "$(redis_totals)") of server time, plus three network round trips"
note "PostgreSQL limits the indexed lookup to five orders and expands them with nested loops in one statement."
report "PostgreSQL 0.176 ms, Redis 0.568 ms in three dependent request phases: the join is faster."
pause

step "Q5. Revenue per category: live aggregation against FT.AGGREGATE over rolled-up sales"
query="SELECT p.category, ROUND(SUM(oi.quantity * oi.unit_price), 2) AS revenue
FROM order_items AS oi JOIN orders AS o USING (order_id) JOIN products AS p USING (product_id)
WHERE o.status <> 'cancelled' GROUP BY p.category ORDER BY revenue DESC;"
echo "$query"
qp -c "${query%;} LIMIT 3;"
qp_explain "$query" | grep -E 'Aggregate|Execution Time'
echo "FT.AGGREGATE demo:qp:idx:product_sales \"*\" GROUPBY 1 @category REDUCE SUM 1 @revenue_cents AS revenue_cents SORTBY 2 @revenue_cents DESC"
aggregate=$(redis FT.AGGREGATE demo:qp:idx:product_sales "*" GROUPBY 1 @category REDUCE SUM 1 @revenue_cents AS revenue_cents \
  SORTBY 2 @revenue_cents DESC LIMIT 0 3 TIMEOUT 0 | tr -d '\r')
if [[ $(head -n 1 <<< "$aggregate") =~ ^[0-9]+$ ]]; then
  tail -n +2 <<< "$aggregate" | paste - - - - | awk '{printf "    %s %.2f\n", $2, $4 / 100}'
else
  echo "    Redis replied: $aggregate"
fi
echo "server time: $(redis_time_us FT.AGGREGATE demo:qp:idx:product_sales "*" GROUPBY 1 @category REDUCE SUM 1 @revenue_cents AS revenue_cents SORTBY 2 @revenue_cents DESC TIMEOUT 0) us"
note "Same totals (Redis stores integer cents); Redis groups 10,000 rolled-up product documents, PostgreSQL 119,961 line items."
report "PostgreSQL live aggregation 32.159 ms, Redis Query Engine over rolled-up data 1.136 ms."
pause

step "Q6. Dashboard read: recomputed, materialized view, precomputed Redis Hash"
qp -c "CREATE MATERIALIZED VIEW qp_revenue_by_category AS SELECT p.category, ROUND(SUM(oi.quantity * oi.unit_price), 2) AS revenue
FROM order_items oi JOIN orders o USING (order_id) JOIN products p USING (product_id) WHERE o.status <> 'cancelled' GROUP BY p.category;"
echo "recomputed (Q5):     $(qp_explain "$query" | grep 'Execution Time')"
echo "materialized view:   $(qp_explain "SELECT category, revenue FROM qp_revenue_by_category ORDER BY revenue DESC;" | grep 'Execution Time')"
echo "Redis HGETALL demo:qp:dashboard:revenue_by_category: $(redis_time_us HGETALL demo:qp:dashboard:revenue_by_category) us"
echo "keeping the view fresh, REFRESH MATERIALIZED VIEW: $(qp -c '\timing on' -c 'REFRESH MATERIALIZED VIEW qp_revenue_by_category;' | grep -o 'Time: .*')"
note "Once both systems read a precomputed result they are equally fast; the difference is how the copy is kept current."
report "recomputed 30.651 ms, materialized view 0.117 ms, Redis Hash 0.132 ms, REFRESH 33.289 ms."
pause

step "Q7. Unsold electronics products: one question, three SQL forms, and Redis on rolled-up sales"
sold="SELECT oi.product_id FROM order_items oi JOIN orders o USING (order_id) WHERE o.status <> 'cancelled'"
for form in \
  "NOT EXISTS|SELECT p.product_id, p.name FROM products p WHERE p.category = 'electronics' AND NOT EXISTS (SELECT 1 FROM order_items oi JOIN orders o USING (order_id) WHERE oi.product_id = p.product_id AND o.status <> 'cancelled') ORDER BY p.product_id;" \
  "NOT IN|SELECT p.product_id, p.name FROM products p WHERE p.category = 'electronics' AND p.product_id NOT IN ($sold) ORDER BY p.product_id;" \
  "LEFT JOIN|SELECT p.product_id, p.name FROM products p LEFT JOIN (SELECT DISTINCT oi.product_id FROM order_items oi JOIN orders o USING (order_id) WHERE o.status <> 'cancelled') s USING (product_id) WHERE p.category = 'electronics' AND s.product_id IS NULL ORDER BY p.product_id;"; do
  sql=${form#*|}
  printf '\n%s: %s\n' "${form%%|*}" "$sql"
  qp_explain "$sql" | grep -E 'Anti Join|SubPlan|Execution Time'
  echo "    products returned: $(qp_value "SELECT count(*) FROM (${sql%;}) t")"
done
echo
echo "Redis: FT.SEARCH demo:qp:idx:product_sales \"@category:{electronics} @units_sold:[0 0]\" NOCONTENT"
echo "    products returned: $(redis FT.SEARCH demo:qp:idx:product_sales "@category:{electronics} @units_sold:[0 0]" NOCONTENT LIMIT 0 0 TIMEOUT 0 DIALECT 2 | head -n 1)"
echo "    server time: $(redis_time_us FT.SEARCH demo:qp:idx:product_sales "@category:{electronics} @units_sold:[0 0]" NOCONTENT LIMIT 0 10000 TIMEOUT 0 DIALECT 2) us"
note "NOT EXISTS becomes an anti-join that stops at the first sale; NOT IN keeps a SubPlan because of its NULL semantics;" \
  "Redis has no subquery and answers from the precomputed units_sold field."
report "NOT EXISTS 4.28 ms, LEFT JOIN 37.17 ms, NOT IN 39.19 ms (EXPLAIN ANALYZE); Redis 0.733 ms."
pause

step "Plan reuse: the prepared Q2 switches to a generic plan after five executions"
qp -c "PREPARE q2(text, numeric, numeric) AS SELECT product_id, name, price, rating FROM products
WHERE category = \$1 AND price BETWEEN \$2 AND \$3 ORDER BY rating DESC LIMIT 10;" \
  -c "EXECUTE q2('electronics', 100, 900);" -c "EXECUTE q2('books', 100, 900);" -c "EXECUTE q2('home', 100, 900);" \
  -c "EXECUTE q2('toys', 100, 900);" -c "EXECUTE q2('sports', 100, 900);" -c "EXECUTE q2('electronics', 5, 2000);" \
  -c "\\echo ===" \
  -c "SELECT name, generic_plans, custom_plans FROM pg_prepared_statements;" \
  -c "EXPLAIN (COSTS OFF) EXECUTE q2('electronics', 5, 2000);" | sed -n '/^===$/,$p' | tail -n +2
note "The generic plan shows \$1, \$2, \$3 instead of values: the statement is no longer planned on every call."
report "auto policy: 5 custom plans, then the generic plan (315 of 320 executions); same plan shape, safe and fastest."
