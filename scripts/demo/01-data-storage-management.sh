#!/usr/bin/env bash
# Demo 01: Data Storage & Management (report Section 3.1, experiments E1 to E6 of Section 5.2).
# A small live version of each experiment on the shop's databases:
#   E1 storage footprint and encoding of 10,000 sessions in both systems
#   E2 cost of one session update (durable PostgreSQL commit against a Redis write)
#   E3 cost of durability (synchronous_commit on/off, appendfsync everysec/always)
#   E4 product-detail cache (query against cached copy, eviction policy)
#   E5 rank of one product and checkout rate limiting
#   E6 MVCC dead row versions and VACUUM, Redis key expiry
# Uses the scratch table demo_sessions and Redis keys demo:*, removed at the end.
source "$(dirname "$0")/lib.sh"
cleanup() {
  redis CONFIG SET appendfsync everysec > /dev/null
  redis_drop_demo_keys
  pg -c "DROP TABLE IF EXISTS demo_sessions;"
}
trap cleanup EXIT

# Server-side microseconds per UPDATE and COMMIT of one session row, averaged over 2,000 commits.
pg_commit_us() {
  pg -c "SET synchronous_commit = $1;" -c "DO \$\$ DECLARE t0 timestamptz := clock_timestamp(); BEGIN
  FOR i IN 1..2000 LOOP UPDATE demo_sessions SET last_seen = i WHERE id = 1 + (i * 7919) % 10000; COMMIT; END LOOP;
  RAISE NOTICE '%', round(extract(epoch FROM clock_timestamp() - t0) * 1e6 / 2000);
END \$\$;" 2>&1 | sed -n 's/^NOTICE:  //p'
}

title "01 Data Storage & Management"

step "E1. Storage footprint: the same 10,000 sessions in PostgreSQL and in Redis"
pg_echo -c "CREATE TABLE demo_sessions (id bigint PRIMARY KEY, user_id bigint, cart_items int, ip text,
  user_agent text, created_at bigint, last_seen bigint);
INSERT INTO demo_sessions SELECT g, g, 3, '10.0.0.' || g % 250, 'Mozilla/5.0', 1763800000, 1763800000
FROM generate_series(1, 10000) g;"
memory_before=$(redis INFO memory | awk -F: '/^used_memory:/ {print $2}' | tr -d '\r')
seq 1 10000 | awk '{print "HSET demo:session:"$1" user_id "$1" cart_items 3 ip 10.0.0."($1%250)" user_agent Mozilla/5.0 created_at 1763800000 last_seen 1763800000"}' | redis > /dev/null
memory_after=$(redis INFO memory | awk -F: '/^used_memory:/ {print $2}' | tr -d '\r')
echo "PostgreSQL table + primary key: $(pg_value "SELECT pg_size_pretty(pg_total_relation_size('demo_sessions'))")"
echo "Redis memory for 10,000 Hashes: $(( (memory_after - memory_before) / 1024 )) kB"
echo "one Hash: encoding $(redis OBJECT ENCODING demo:session:1), $(redis MEMORY USAGE demo:session:1) bytes"
note "Small Hashes use the compact listpack encoding; every key still pays its own overhead in RAM."
pause

step "E2. One session update: durable PostgreSQL commit against a Redis write (server-side time)"
echo "PostgreSQL: $(pg_commit_us on) us per update and commit"
hset_updates() { for i in $(seq 1 2000); do echo "HSET demo:session:$(( 1 + (i * 7919) % 10000 )) last_seen $i"; done | redis; }
echo "Redis: $(redis_usec_per_call HSET hset_updates) us per HSET"
note "Each PostgreSQL commit waits for the WAL flush to disk; the Redis write stays in memory."
pause

step "E3. Cost of durability: what each setting may lose and what it costs"
durability_row() { awk -v name="$1" -v us="$2" 'BEGIN {if (us < 1) us = 1; printf "    %-38s %10.0f %10.0f\n", name, us, 1e6 / us}'; }
printf '    %-38s %10s %10s\n' "Setting (one client)" "us/write" "writes/s"
for setting in on off; do
  durability_row "PostgreSQL synchronous_commit = $setting" "$(pg_commit_us "$setting")"
done
for fsync_mode in everysec always; do
  redis CONFIG SET appendfsync "$fsync_mode" > /dev/null
  sets_per_second=$(docker compose exec -T redis redis-benchmark -t set -n 2000 -c 1 -r 1000 --csv |
    tr -d '\r' | awk -F'"' '$2 == "SET" {print $4}')
  durability_row "Redis appendfsync $fsync_mode" "$(awk -v rate="$sets_per_second" 'BEGIN {print 1e6 / rate}')"
done
redis CONFIG SET appendfsync everysec > /dev/null
redis EVAL "for _, key in ipairs(redis.call('KEYS', 'key:*')) do redis.call('DEL', key) end" 0 > /dev/null
note "Off/everysec may lose the last moment of writes after a crash; on/always lose nothing acknowledged but wait for the disk." \
  "PostgreSQL times are measured inside the server; Redis times include the client round trip of redis-benchmark."
pause

step "E4. Product-detail cache: the query against its cached copy"
product_id=$(pg_value "SELECT product_id FROM reviews GROUP BY product_id ORDER BY count(*) DESC LIMIT 1")
query="SELECT p.id, p.name, p.price, c.name AS category, avg(r.rating) AS rating, count(r.id) AS reviews
FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN reviews r ON r.product_id = p.id
WHERE p.id = $product_id GROUP BY p.id, c.name;"
echo "$query"
explain "$query" | grep 'Execution Time' | sed 's/^ */PostgreSQL query: /'
redis SET demo:cache:product "$(pg_value "SELECT row_to_json(t) FROM (${query%;}) t")" EX 300 > /dev/null
echo "Redis GET of the cached JSON: $(redis_time_us GET demo:cache:product) us"
redis INFO stats | grep -E '^(keyspace_hits|keyspace_misses|evicted_keys):'
echo "eviction policy: $(redis CONFIG GET maxmemory-policy | tail -1), limit $(redis CONFIG GET maxmemory | tail -1) bytes"
note "LFU keeps the most visited product pages when memory is full."
pause

step "E5. Top 5 best sellers, and checkout rate limiting with INCR + EXPIRE NX"
# Ties are ordered like ZRANGE ... REV: by member, compared as text, descending.
query="SELECT oi.product_id, sum(oi.quantity) AS units
FROM order_items oi JOIN orders o ON o.id = oi.order_id
WHERE o.status <> 'cancelled'
GROUP BY oi.product_id
ORDER BY units DESC, oi.product_id::text DESC
LIMIT 5;"
echo "PostgreSQL aggregates the orders; Redis reads the sorted set: ZRANGE bestsellers 0 4 REV WITHSCORES"
printf '    %-6s %-20s %-20s\n' Rank "PostgreSQL" "Redis"
paste <(pg_value "$query" | tr '|' ' ') <(redis ZRANGE bestsellers 0 4 REV WITHSCORES | paste -d ' ' - -) |
  awk '{printf "    %-6d product %-4s %4s u   product %-4s %4s u\n", NR, $1, $2, $3, $4}'
echo "    process time: PostgreSQL $(explain "$query" | grep 'Execution Time' | sed 's/.*: //')," \
  "Redis $(redis_time_us ZRANGE bestsellers 0 4 REV WITHSCORES) us"
note "The shop allows 5 checkouts per customer per minute:"
key="demo:rate:checkout:7:$(( $(date +%s) / 60 ))"
for attempt in 1 2 3 4 5 6; do
  count=$(redis INCR "$key"); redis EXPIRE "$key" 60 NX > /dev/null
  [[ $count -le 5 ]] && verdict=allowed || verdict=refused
  echo "    attempt $attempt: counter $count -> $verdict (TTL $(redis TTL "$key") s)"
done
pause

step "E6. MVCC: every UPDATE leaves an old row version that VACUUM reclaims"
stats="SELECT n_tup_upd AS updates, n_tup_hot_upd AS hot_updates, n_dead_tup AS dead_rows
FROM pg_stat_user_tables WHERE relname = 'demo_sessions';"
pg_echo -c "UPDATE demo_sessions SET last_seen = last_seen + 1;"
pg -c "SELECT pg_sleep(0.5);" > /dev/null
pg -c "$stats"
pg_echo -c "VACUUM demo_sessions;"
pg -c "$stats"
note "The shop's inventory table uses fillfactor 70, so stock updates stay in the same page (HOT) and are pruned early."
echo
note "Redis: an expired key disappears without any cleanup job."
redis SET demo:session:expiring '{"userId":1}' EX 3 > /dev/null
echo "TTL demo:session:expiring = $(redis TTL demo:session:expiring) s"
sleep 4
echo "after 4 s: EXISTS = $(redis EXISTS demo:session:expiring)"
