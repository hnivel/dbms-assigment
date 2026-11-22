#!/usr/bin/env bash
# Demo 02: Indexing (report Section 3.2, experiments E1 to E6 of Section 5.3).
# The seed catalogue is too small for the planner to prefer an index, so the experiments run on
# scratch copies with 300,000 products and 500,000 orders:
#   E1 point lookup by id: no index, B-tree, hash index
#   E2 category page: composite B-tree (category_id, price) removes the sort
#   E3 order history: B-tree (customer_id, created_at DESC)
#   E4 product search: ILIKE without index, trigram GIN (used by the shop) and full-text tsvector GIN
#   E5 best sellers: B-tree on sales_count DESC, and the Redis Sorted Set of the shop
#   E6 cost of indexes on writes and storage
# The scratch tables demo_idx_products and demo_idx_orders are dropped at the end.
source "$(dirname "$0")/lib.sh"
trap 'pg -c "DROP TABLE IF EXISTS demo_idx_products, demo_idx_orders;"' EXIT

timed_explain() { printf '%-34s' "$1"; explain "$2" | grep -E 'Scan|Sort Key|Execution Time' | sed 's/ (actual.*//' | paste -sd'|' | sed 's/  */ /g; s/|/ | /g'; }

title "02 Indexing"

step "Indexes of the shop schema"
pg -c "SELECT tablename, indexname, indexdef FROM pg_indexes
WHERE schemaname = 'public' AND indexname NOT LIKE '%pkey' AND tablename <> 'pgmigrations' ORDER BY tablename;"
pause

step "Build the scratch tables (no index yet)"
pg_echo -c "CREATE TABLE demo_idx_products AS
SELECT g AS id, 1 + g % 20 AS category_id, round((random() * 2000)::numeric, 2) AS price,
       (random() * 5000)::int AS sales_count,
       (ARRAY['Sony', 'Bose', 'Apple', 'Samsung', 'Anker', 'Dell', 'Asus', 'Xiaomi'])[1 + g % 8] || ' ' ||
       (ARRAY['Wireless Headphones', 'Gaming Laptop', 'Fast Charger', 'Smart Phone', 'Bluetooth Speaker',
              'Smart Watch', 'Wireless Mouse', 'Tablet'])[1 + (g / 8) % 8] || ' ' || g AS name
FROM generate_series(1, 300000) AS g;
CREATE TABLE demo_idx_orders AS
SELECT g AS id, 1 + (random() * 24999)::int AS customer_id, now() - random() * interval '2 years' AS created_at
FROM generate_series(1, 500000) AS g;
ANALYZE demo_idx_products; ANALYZE demo_idx_orders;"
pause

step "E1. Point lookup of a product by id"
query="SELECT * FROM demo_idx_products WHERE id = 123456;"
echo "$query"
timed_explain "no index:" "$query"
pg -c "CREATE INDEX demo_idx_products_id_hash ON demo_idx_products USING hash (id);"
timed_explain "hash index:" "$query"
pg -c "DROP INDEX demo_idx_products_id_hash; CREATE INDEX demo_idx_products_id ON demo_idx_products (id);"
timed_explain "B-tree:" "$query"
pause

step "E2. Category page: equality, range, ORDER BY and LIMIT"
query="SELECT id, name, price FROM demo_idx_products WHERE category_id = 7 AND price BETWEEN 500 AND 1500 ORDER BY price LIMIT 20;"
echo "$query"
timed_explain "no index:" "$query"
pg -c "CREATE INDEX demo_idx_products_category_price ON demo_idx_products (category_id, price);"
timed_explain "B-tree (category_id, price):" "$query"
note "The index returns the rows already ordered by price, so the Sort node disappears."
pause

step "E3. Order history: the 10 newest orders of one customer"
query="SELECT id, created_at FROM demo_idx_orders WHERE customer_id = 4242 ORDER BY created_at DESC LIMIT 10;"
echo "$query"
timed_explain "no index:" "$query"
pg -c "CREATE INDEX demo_idx_orders_customer ON demo_idx_orders (customer_id);"
timed_explain "B-tree (customer_id):" "$query"
pg -c "CREATE INDEX demo_idx_orders_customer_created ON demo_idx_orders (customer_id, created_at DESC);"
timed_explain "B-tree (customer_id, created_at):" "$query"
pause

step "E4. Product search: \"wireless headphones\""
query_like="SELECT count(*) FROM demo_idx_products WHERE name ILIKE '%wireless headphones%';"
query_fts="SELECT count(*) FROM demo_idx_products WHERE to_tsvector('simple', name) @@ plainto_tsquery('simple', 'wireless headphones');"
echo "$query_like"
timed_explain "ILIKE, no index:" "$query_like"
pg -c "CREATE INDEX demo_idx_products_name_trgm ON demo_idx_products USING gin (name gin_trgm_ops);"
timed_explain "ILIKE, trigram GIN (the shop):" "$query_like"
echo "$query_fts"
pg -c "CREATE INDEX demo_idx_products_name_fts ON demo_idx_products USING gin (to_tsvector('simple', name));"
timed_explain "full-text, tsvector GIN:" "$query_fts"
note "The rarer the searched words, the larger the gain: a product number matches one row through the index."
timed_explain "ILIKE rare token, trigram GIN:" "SELECT count(*) FROM demo_idx_products WHERE name ILIKE '%123456%';"
pause

step "E5. Best sellers: top 10 by sales_count"
query="SELECT id, name, sales_count FROM demo_idx_products ORDER BY sales_count DESC LIMIT 10;"
echo "$query"
timed_explain "no index:" "$query"
pg -c "CREATE INDEX demo_idx_products_sales ON demo_idx_products (sales_count DESC);"
timed_explain "B-tree (sales_count DESC):" "$query"
echo "Redis ZRANGE bestsellers 0 9 REV (the shop's ranking): $(redis_time_us ZRANGE bestsellers 0 9 REV) us"
echo "encoding: $(redis OBJECT ENCODING bestsellers), members: $(redis ZCARD bestsellers)"
note "A Sorted Set stays ordered on every ZINCRBY: a listpack while small, a skip list above zset-max-listpack-entries."
pause

step "E6. Every index costs space and slows down writes"
pg -c "SELECT pg_size_pretty(pg_relation_size('demo_idx_products')) AS table_size,
       pg_size_pretty(pg_indexes_size('demo_idx_products')) AS indexes_size,
       (SELECT count(*) FROM pg_indexes WHERE tablename = 'demo_idx_products') AS indexes;"
insert_rows() { echo "INSERT INTO demo_idx_products SELECT g, 1 + g % 20, 1, 1, 'Sony Tablet ' || g FROM generate_series($1, $2) g;"; }
printf 'insert 50,000 rows with 5 indexes: '
pg -c "\\timing on" -c "$(insert_rows 300001 350000)" | grep Time
pg -c "DROP INDEX demo_idx_products_id, demo_idx_products_category_price, demo_idx_products_name_trgm,
       demo_idx_products_name_fts, demo_idx_products_sales;"
printf 'insert 50,000 rows without index:  '
pg -c "\\timing on" -c "$(insert_rows 350001 400000)" | grep Time
note "Index only what a frequent query needs: each index is updated on every write."
