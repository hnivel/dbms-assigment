#!/usr/bin/env bash
# Demo 03: Query Processing (report Section 3.3, experiments of Section 5.4).
# Runs on the workload of the report (Appendix C): the generator, seed and scale of the query-dbms
# repository (10,000 products, 5,000 customers, 40,000 orders, 119,961 order items), loaded into the
# shop's containers as a separate PostgreSQL schema demo_qp and Redis keys demo:qp:*.
# The shop's own tables and keys are never touched. Everything is removed at the end.
# The steps are numbered as in the report:
#   Q1 top 10 best sellers
#   Q2 order history of one customer
#   Q3 revenue per category
#   Q4 repeated dashboard read
#   Q5 unsold products, three SQL forms
#   Q6 plan reuse of a prepared statement (narrow and broad price range, as in the report)
# Product lookup by id and composite filtering are index lookups, shown by demo 02 (Indexing E1, E2).
# Times are one server-side run in ms: EXPLAIN ANALYZE for PostgreSQL, INFO commandstats for Redis.
# Needs python3 on the host (standard library only) to generate the data.
# Query Engine commands pass TIMEOUT 0: the shop's Redis stops a search after 500 ms (search-timeout) and
# then returns partial results, which a slow laptop can reach on the first run.
source "$(dirname "$0")/lib.sh"
workdir=$(mktemp -d)
cleanup() {
  redis FT.DROPINDEX demo:qp:idx:product_sales > /dev/null 2>&1 || true
  redis_drop_demo_keys
  pg -c "SET client_min_messages = warning; DROP SCHEMA IF EXISTS demo_qp CASCADE;"
  rm -rf "$workdir"
}
trap cleanup EXIT

# psql inside the schema demo_qp, so the SQL is exactly the SQL of Appendix C.
qp() { pg -c "SET search_path TO demo_qp" "$@"; }
qp_value() { qp -At -c "$1"; }
qp_plan() {
  qp -c "EXPLAIN (ANALYZE, COSTS OFF, BUFFERS OFF) $1" |
    grep -v -E '^\s*(Planning Time|Rows Removed by|Heap Blocks|\(|QUERY PLAN|-+$)'
}
# Execution time of a PostgreSQL query in ms, from EXPLAIN ANALYZE.
pg_ms() { qp_plan "$1" | awk '/Execution Time/ {print $3}'; }
# Server time of one Redis command in ms, from INFO commandstats.
redis_ms() { awk -v us="$(redis_time_us "$@")" 'BEGIN {printf "%.3f", us / 1000}'; }
# Calls and server microseconds of the commands Q2 sends, so that other clients of the shop's Redis
# (the running app, the replica, health checks) are not counted.
redis_totals() {
  redis INFO commandstats | tr -d '\r' | awk -F'[:,=]' '
    $1 == "cmdstat_zrevrange" || $1 == "cmdstat_hgetall" || $1 == "cmdstat_get" || $1 == "cmdstat_hget" {c += $3; u += $5}
    END {print c + 0, u + 0}'
}
side() { printf '\n\033[1;33m%s\033[0m\n' "$1"; }
show() { sed 's/^/    /'; }
row() { printf '    %-44s %12s %s\n' "$1" "$2" "${3:-}"; }
# Short conclusion of a query, in green.
verdict() {
  printf '\n\033[1;32m  => %s\n' "$1"
  shift
  (($#)) && printf '     %s\n' "$@"
  printf '\033[0m'
}

title "03 Query Processing"

step "Load the workload of the report (schema demo_qp, keys demo:qp:*)"
python3 -I "$(dirname "$0")/qp_workload.py" "$workdir" > /dev/null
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
redis_load=$(redis --pipe < "$workdir/redis.resp" | tail -n 1)
redis FT.CREATE demo:qp:idx:product_sales ON HASH PREFIX 1 demo:qp:product_sales: SCHEMA category TAG SORTABLE \
  units_sold NUMERIC SORTABLE revenue_cents NUMERIC SORTABLE > /dev/null
until [[ $(redis FT.INFO demo:qp:idx:product_sales | awk 'found {print; exit} /^indexing$/ {found = 1}') == 0 ]]; do sleep 0.2; done
side "PostgreSQL"
qp_value "SELECT format('%s products, %s customers, %s orders, %s order items', (SELECT count(*) FROM products),
  (SELECT count(*) FROM customers), (SELECT count(*) FROM orders), (SELECT count(*) FROM order_items))" | show
side "Redis"
echo "$redis_load; memory $(redis INFO memory | tr -d '\r' | awk -F: '$1 == "used_memory_human" {print $2}')" | show
pause

step "Q1. Top 10 best sellers"
query="SELECT p.product_id, p.name, SUM(oi.quantity) AS units_sold
FROM products AS p JOIN order_items AS oi USING (product_id) JOIN orders AS o USING (order_id)
WHERE o.status <> 'cancelled'
GROUP BY p.product_id, p.name ORDER BY units_sold DESC LIMIT 10;"
side "PostgreSQL: join, group and sort at every read"
echo "$query" | show
echo
qp_plan "$query" | grep -E 'Aggregate|Hash Join' | show
row "time" "$(pg_ms "$query") ms"
row "top 3 (product units)" "" "$(qp -At -F ' ' -c "SELECT product_id, units_sold FROM (${query%;}) t LIMIT 3" | paste -sd ',' | sed 's/,/, /g')"
side "Redis: Sorted Set kept up to date at every order"
echo "ZREVRANGE demo:qp:ranking:best_sellers 0 9 WITHSCORES" | show
echo
row "time" "$(redis_ms ZREVRANGE demo:qp:ranking:best_sellers 0 9 WITHSCORES) ms"
row "top 3 (product units)" "" "$(redis ZREVRANGE demo:qp:ranking:best_sellers 0 2 WITHSCORES | paste -d ' ' - - | paste -sd ',' | sed 's/,/, /g')"
verdict "Same top 3. PostgreSQL recomputes the ranking at every read; Redis returns a ranking maintained at every order."
pause

step "Q2. Five latest orders of customer 42 with items and product names"
query="WITH recent AS (
    SELECT order_id, created_at, status FROM orders
    WHERE customer_id = 42 ORDER BY created_at DESC LIMIT 5)
SELECT r.order_id, r.created_at, r.status, p.name, oi.quantity, oi.unit_price
FROM recent AS r JOIN order_items AS oi USING (order_id) JOIN products AS p USING (product_id)
ORDER BY r.created_at DESC, oi.order_item_id;"
side "PostgreSQL: one statement with joins"
echo "$query" | show
echo
qp_plan "$query" | grep -E 'Nested Loop|Index Scan' | show
row "time" "$(pg_ms "$query") ms"
row "rows" "$(qp_value "SELECT count(*) FROM (${query%;}) t")"
side "Redis: no joins, three dependent phases assembled by the application"
before=$(redis_totals)
orders=$(redis ZREVRANGE demo:qp:customer_orders:42 0 4 | tr -d '\r')
items=$(for o in $orders; do printf 'HGETALL demo:qp:order:%s\nGET demo:qp:order_items:%s\n' "$o" "$o"; done | redis)
products=$(grep -o '"product_id":"[0-9]*"' <<< "$items" | grep -o '[0-9]*' | sort -un)
printf 'HGET demo:qp:product:%s name\n' $products | redis > /dev/null
after=$(redis_totals)
echo "1. ZREVRANGE demo:qp:customer_orders:42 0 4          -> 5 orders: $(echo $orders)" | show
echo "2. HGETALL demo:qp:order:<id>, GET demo:qp:order_items:<id>  -> $(grep -o '"order_item_id"' <<< "$items" | wc -l) items" | show
echo "3. HGET demo:qp:product:<id> name                    -> $(wc -w <<< "$products") names" | show
echo
row "time (server, without the 3 round trips)" "$(awk -v b="$before" -v a="$after" 'BEGIN {split(b, x, " "); split(a, y, " "); printf "%.3f", (y[2] - x[2]) / 1000}') ms"
row "commands" "$(awk -v b="$before" -v a="$after" 'BEGIN {split(b, x, " "); split(a, y, " "); print y[1] - x[1]}')"
verdict "PostgreSQL answers in one statement; Redis needs three dependent round trips and assembly in the application."
pause

step "Q3. Revenue per category"
query="SELECT p.category, ROUND(SUM(oi.quantity * oi.unit_price), 2) AS revenue
FROM order_items AS oi JOIN orders AS o USING (order_id) JOIN products AS p USING (product_id)
WHERE o.status <> 'cancelled'
GROUP BY p.category ORDER BY revenue DESC;"
side "PostgreSQL: aggregate 119,961 order items"
echo "$query" | show
echo
qp_plan "$query" | grep -E 'Aggregate' | show
row "time" "$(pg_ms "$query") ms"
qp -At -F ' ' -c "${query%;} LIMIT 3" | awk '{printf "    %-44s %12s\n", "revenue " $1, $2}'
side "Redis: FT.AGGREGATE over 10,000 product-sales documents rolled up in advance"
echo 'FT.AGGREGATE demo:qp:idx:product_sales "*"
  GROUPBY 1 @category REDUCE SUM 1 @revenue_cents AS revenue_cents
  SORTBY 2 @revenue_cents DESC' | show
echo
row "time" "$(redis_ms FT.AGGREGATE demo:qp:idx:product_sales "*" GROUPBY 1 @category REDUCE SUM 1 @revenue_cents AS revenue_cents SORTBY 2 @revenue_cents DESC TIMEOUT 0) ms"
aggregate=$(redis FT.AGGREGATE demo:qp:idx:product_sales "*" GROUPBY 1 @category REDUCE SUM 1 @revenue_cents AS revenue_cents \
  SORTBY 2 @revenue_cents DESC LIMIT 0 3 TIMEOUT 0 | tr -d '\r')
if [[ $(head -n 1 <<< "$aggregate") =~ ^[0-9]+$ ]]; then
  tail -n +2 <<< "$aggregate" | paste - - - - | awk '{printf "    %-44s %12.2f\n", "revenue " $2, $4 / 100}'
else
  echo "Redis replied: $aggregate" | show
fi
verdict "Same totals. Redis aggregates 10,000 rolled-up documents instead of 119,961 order items."
pause

step "Q4. Dashboard read again and again: recompute or read a precomputed result"
qp -c "CREATE MATERIALIZED VIEW qp_revenue_by_category AS
SELECT p.category, ROUND(SUM(oi.quantity * oi.unit_price), 2) AS revenue
FROM order_items oi JOIN orders o USING (order_id) JOIN products p USING (product_id)
WHERE o.status <> 'cancelled' GROUP BY p.category;"
echo "PostgreSQL  CREATE MATERIALIZED VIEW qp_revenue_by_category AS <query of Q3>
            SELECT category, revenue FROM qp_revenue_by_category
            REFRESH MATERIALIZED VIEW qp_revenue_by_category
Redis       HGETALL demo:qp:dashboard:revenue_by_category" | show
echo
row "PostgreSQL  recompute (query of Q3)" "$(pg_ms "$query") ms"
row "PostgreSQL  read the materialized view" "$(pg_ms "SELECT category, revenue FROM qp_revenue_by_category ORDER BY revenue DESC;") ms"
row "Redis       read the precomputed Hash" "$(redis_ms HGETALL demo:qp:dashboard:revenue_by_category) ms"
row "PostgreSQL  REFRESH the materialized view" "$(qp -c '\timing on' -c 'REFRESH MATERIALIZED VIEW qp_revenue_by_category;' | awk '/^Time:/ {print $2}') ms"
verdict "Once both precompute, both read fast; the cost moves to keeping the copy fresh (REFRESH or an update per order)."
pause

step "Q5. Unsold electronics products: one question, three SQL forms"
sold="SELECT oi.product_id FROM order_items oi JOIN orders o USING (order_id) WHERE o.status <> 'cancelled'"
not_exists="SELECT p.product_id, p.name FROM products p
WHERE p.category = 'electronics' AND NOT EXISTS (
  SELECT 1 FROM order_items oi JOIN orders o USING (order_id)
  WHERE oi.product_id = p.product_id AND o.status <> 'cancelled')
ORDER BY p.product_id;"
not_in="SELECT p.product_id, p.name FROM products p
WHERE p.category = 'electronics' AND p.product_id NOT IN (
  $sold)
ORDER BY p.product_id;"
left_join="SELECT p.product_id, p.name FROM products p
LEFT JOIN (SELECT DISTINCT oi.product_id FROM order_items oi JOIN orders o USING (order_id)
           WHERE o.status <> 'cancelled') s USING (product_id)
WHERE p.category = 'electronics' AND s.product_id IS NULL
ORDER BY p.product_id;"
side "PostgreSQL"
for name in not_exists not_in left_join; do
  printf -- '-- %s\n%s\n\n' "$(tr '_' ' ' <<< "${name^^}")" "${!name}" | show
done
printf '    %-12s %-24s %12s %8s\n' "form" "plan chosen" "time" "rows"
for name in not_exists not_in left_join; do
  sql=${!name}
  plan=$(qp_plan "$sql" | grep -o -E 'Nested Loop Anti Join|Hash Right Anti Join|Hash Anti Join|hashed SubPlan' | head -n 1)
  printf '    %-12s %-24s %9s ms %8s\n' "$(tr '_' ' ' <<< "${name^^}")" "$plan" "$(pg_ms "$sql")" "$(qp_value "SELECT count(*) FROM (${sql%;}) t")"
done
side "Redis: no subquery, a precomputed units_sold field"
echo 'FT.SEARCH demo:qp:idx:product_sales "@category:{electronics} @units_sold:[0 0]" NOCONTENT' | show
echo
row "time" "$(redis_ms FT.SEARCH demo:qp:idx:product_sales "@category:{electronics} @units_sold:[0 0]" NOCONTENT LIMIT 0 10000 TIMEOUT 0 DIALECT 2) ms"
row "rows" "$(redis FT.SEARCH demo:qp:idx:product_sales "@category:{electronics} @units_sold:[0 0]" NOCONTENT LIMIT 0 0 TIMEOUT 0 DIALECT 2 | head -n 1)"
verdict "Same rows, different plans: only NOT EXISTS becomes an anti-join; NOT IN cannot, because of NULL." \
  "Redis reads a precomputed units_sold field instead of running a subquery."
pause

step "Q6. Plan reuse: a prepared statement switches to a generic plan after five executions"
side "PostgreSQL"
echo "PREPARE q6(text, numeric, numeric) AS
  SELECT product_id, name, price, rating FROM products
  WHERE category = \$1 AND price BETWEEN \$2 AND \$3 ORDER BY rating DESC LIMIT 10;
EXECUTE q6('electronics', 100, 110);      -- narrow range (7 products), five times
EXECUTE q6('electronics', 0, 1000000);    -- broad range (1,250 products), sixth execution" | show
echo
narrow=(-c "EXECUTE q6('electronics', 100, 110);")
qp -c "PREPARE q6(text, numeric, numeric) AS SELECT product_id, name, price, rating FROM products
WHERE category = \$1 AND price BETWEEN \$2 AND \$3 ORDER BY rating DESC LIMIT 10;" \
  "${narrow[@]}" "${narrow[@]}" "${narrow[@]}" "${narrow[@]}" "${narrow[@]}" \
  -c "EXECUTE q6('electronics', 0, 1000000);" \
  -c "\\echo ===" \
  -c "SELECT name, generic_plans, custom_plans FROM pg_prepared_statements;" \
  -c "EXPLAIN (ANALYZE, COSTS OFF, BUFFERS OFF) EXECUTE q6('electronics', 0, 1000000);" | sed -n '/^===$/,$p' | tail -n +2 \
  | grep -v -E '^\s*(Planning Time|Rows Removed by|Heap Blocks|Index Searches)' | show
verdict "Five custom plans, then the generic plan (\$1, \$2, \$3): planning is skipped from the sixth execution." \
  "The broad range runs on the same plan shape, so reusing the plan is safe here, as in the report."
