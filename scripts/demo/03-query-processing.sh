#!/usr/bin/env bash
# Demo 03: Query Processing (report Section 3.3, queries Q1 to Q7 and plan reuse of Section 5.4).
# Runs the seven query types on the shop's seed data in both systems:
#   Q1 product lookup by id            Q2 category filter with price range and sorting (Redis Query Engine)
#   Q3 top 10 best sellers             Q4 order history of one customer with items (joins)
#   Q5 revenue per category            Q6 dashboard: recomputed, materialized view, precomputed Redis Hash
#   Q7 unsold products in three formulations, then plan reuse of a prepared statement
# The seed data is small, so absolute times are lower than in the report; the plans are the point.
# Uses the materialized view demo_qp_revenue, Redis keys demo:* and the index demo:idx:products, removed at the end.
source "$(dirname "$0")/lib.sh"
cleanup() {
  redis FT.DROPINDEX demo:idx:products > /dev/null 2>&1 || true
  redis_drop_demo_keys
  pg -c "DROP MATERIALIZED VIEW IF EXISTS demo_qp_revenue;"
}
trap cleanup EXIT

title "03 Query Processing"

step "Copy the catalogue into Redis Hashes and index them with the Query Engine"
pg -At -c "SELECT format('HSET demo:product:%s name \"%s\" category %s price %s', p.id, replace(p.name, '\"', ''), c.name, p.price)
FROM products p JOIN categories c ON c.id = p.category_id;" | redis > /dev/null
redis FT.CREATE demo:idx:products ON HASH PREFIX 1 demo:product: SCHEMA name TEXT category TAG price NUMERIC SORTABLE > /dev/null
sleep 1
echo "FT.CREATE demo:idx:products ON HASH PREFIX 1 demo:product: SCHEMA name TEXT category TAG price NUMERIC SORTABLE"
echo "indexed documents: $(redis FT.INFO demo:idx:products | awk 'found {print; exit} /^num_docs$/ {found = 1}')"
pause

step "Q1. Product lookup by id"
explain "SELECT * FROM products WHERE id = 1;" | grep -E 'Scan|Execution Time'
echo "Redis HGETALL demo:product:1: $(redis_time_us HGETALL demo:product:1) us"
pause

step "Q2. Category filter with price range, sorted by price"
query="SELECT p.id, p.name, p.price FROM products p WHERE p.category_id = 3 AND p.price BETWEEN 500000 AND 3000000 ORDER BY p.price LIMIT 10;"
echo "$query"
explain "$query" | grep -E 'Scan|Sort|Execution Time'
echo "FT.SEARCH demo:idx:products \"@category:{Headphones} @price:[500000 3000000]\" SORTBY price LIMIT 0 10"
redis FT.SEARCH demo:idx:products "@category:{Headphones} @price:[500000 3000000]" SORTBY price LIMIT 0 3 RETURN 2 name price |
  awk 'NR == 1 {print "    " $0 " matches, first three:"} /^name$/ {getline; print "    " $0}' 
echo "server time: $(redis_time_us FT.SEARCH demo:idx:products "@category:{Headphones} @price:[500000 3000000]" SORTBY price LIMIT 0 10) us"
note "PostgreSQL chooses a plan from statistics; the Query Engine intersects a TAG and a NUMERIC iterator."
pause

step "Q3. Top 10 best sellers: live aggregation against the precomputed Sorted Set"
query="SELECT oi.product_id, sum(oi.quantity) AS units FROM order_items oi JOIN orders o ON o.id = oi.order_id
WHERE o.status <> 'cancelled' GROUP BY oi.product_id ORDER BY units DESC LIMIT 10;"
echo "$query"
explain "$query" | grep -E 'Aggregate|Hash Join|Execution Time'
echo "Redis ZRANGE bestsellers 0 9 REV: $(redis_time_us ZRANGE bestsellers 0 9 REV) us"
note "Redis wins because the answer was computed in advance: each order runs ZINCRBY after the PostgreSQL commit."
pause

step "Q4. Order history of one customer: orders, items and product names in one statement"
customer=$(pg_value "SELECT user_id FROM orders GROUP BY user_id ORDER BY count(*) DESC OFFSET 1 LIMIT 1")
query="SELECT o.id, o.created_at, o.status, p.name, oi.quantity FROM orders o
JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
WHERE o.user_id = $customer ORDER BY o.created_at DESC LIMIT 10;"
echo "$query"
explain "$query" | grep -E 'Scan|Join|Nested Loop|Execution Time'
note "Redis has no joins: the same page needs one read for the order list, then one per order and per product."
pause

step "Q5. Revenue per category: join, aggregate and sort"
query="SELECT c.name, sum(oi.quantity * oi.unit_price) AS revenue FROM order_items oi
JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id JOIN categories c ON c.id = p.category_id
WHERE o.status <> 'cancelled' GROUP BY c.name ORDER BY revenue DESC;"
pg_echo -c "$query"
explain "$query" | grep -E 'Aggregate|Execution Time'
pause

step "Q6. Dashboard read: recomputed, materialized view, precomputed Redis Hash"
pg -c "CREATE MATERIALIZED VIEW demo_qp_revenue AS ${query%;};"
echo "recomputed:         $(explain "$query" | grep 'Execution Time')"
echo "materialized view:  $(explain "SELECT * FROM demo_qp_revenue;" | grep 'Execution Time')"
pg -At -c "SELECT format('HSET demo:dashboard \"%s\" %s', name, revenue) FROM demo_qp_revenue;" | redis > /dev/null
echo "Redis HGETALL demo:dashboard: $(redis_time_us HGETALL demo:dashboard) us"
note "Precomputing makes both systems fast; the cost moves to keeping the copy fresh (REFRESH or an update per order)."
pause

step "Q7. Products never sold: one question, three formulations"
for form in \
  "NOT EXISTS|SELECT p.id FROM products p WHERE NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.product_id = p.id);" \
  "NOT IN|SELECT p.id FROM products p WHERE p.id NOT IN (SELECT product_id FROM order_items);" \
  "LEFT JOIN|SELECT p.id FROM products p LEFT JOIN order_items oi ON oi.product_id = p.id WHERE oi.product_id IS NULL;"; do
  printf '\n%s: %s\n' "${form%%|*}" "${form#*|}"
  explain "${form#*|}" | grep -E 'Anti Join|SubPlan|Execution Time'
done
note "NOT EXISTS and LEFT JOIN become an Anti Join; NOT IN keeps a SubPlan because of its NULL semantics."
pause

step "Plan reuse: a prepared statement switches to a generic plan after five executions"
pg -c "PREPARE category_page(bigint) AS SELECT id, name, price FROM products WHERE category_id = \$1 ORDER BY price LIMIT 20;" \
  -c "EXECUTE category_page(1);" -c "EXECUTE category_page(2);" -c "EXECUTE category_page(3);" \
  -c "EXECUTE category_page(4);" -c "EXECUTE category_page(5);" -c "EXECUTE category_page(1);" \
  -c "SELECT name, generic_plans, custom_plans FROM pg_prepared_statements;" \
  -c "EXPLAIN (COSTS OFF) EXECUTE category_page(1);" | tail -n 11
note "The generic plan shows \$1 instead of a value: the statement is no longer planned on every call."
