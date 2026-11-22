#!/usr/bin/env bash
# Demo 06: Scalability (report Section 3.6, experiments S1 and S2 of Section 5.7).
#   S1 PostgreSQL streaming replication of the shop: standby state, a stale read while replay is paused,
#      standby lag under write load with async against sync replication, and a manual failover
#      (pg_promote) on a throwaway primary and standby
#   Redis replica serving stale data when its link is down (replica-serve-stale-data yes/no)
#   S2 Redis Cluster on six throwaway nodes: hash slots, MOVED, CROSSSLOT, hash tags and automatic failover
# The shop's databases are only read, paused for replay and switched to synchronous replication for a moment;
# every setting is restored at the end. Throwaway containers are named bkmart-demo-scale-*.
source "$(dirname "$0")/lib.sh"
network=bkmart-demo-scale
cleanup() {
  pg_replica -c "SELECT pg_wal_replay_resume();" > /dev/null 2>&1 || true
  pg -c "ALTER SYSTEM RESET synchronous_standby_names;" -c "SELECT pg_reload_conf();" > /dev/null
  pg -c "DROP TABLE IF EXISTS demo_sc_prices;" -c "DROP DATABASE IF EXISTS demo_scale;" > /dev/null
  docker ps -aq --filter "name=bkmart-demo-scale-" | xargs -r docker rm -f -v > /dev/null
  docker network rm "$network" > /dev/null 2>&1 || true
}
trap cleanup EXIT

pgbench() { docker compose exec -T postgres sh -c 'exec pgbench -U "$POSTGRES_USER" "$@" 2>&1' pgbench "$@"; }
ip_of() { docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$1"; }
wait_for_log() { until [[ $(docker logs "$1" 2>&1 | grep -c "$2") -ge $3 ]]; do sleep 0.3; done; }

title "06 Scalability"
docker network create "$network" > /dev/null

step "S1. The shop's primary streams its WAL to one hot standby"
pg -c "SELECT application_name, state, sync_state, replay_lag FROM pg_stat_replication;"
echo "standby in recovery mode: $(pg_replica -At -c "SELECT pg_is_in_recovery();")"
note "The shop sends product search to the standby and every write and checkout read to the primary."
pause

step "S1. Stale read: while the standby has not replayed a change, it still answers with the old value"
pg -c "CREATE TABLE demo_sc_prices (product_id int PRIMARY KEY, price int); INSERT INTO demo_sc_prices VALUES (1, 10);"
sleep 0.3
echo "SELECT pg_wal_replay_pause();  -- on the standby, to make a lagging replica visible"
pg_replica -c "SELECT pg_wal_replay_pause();" > /dev/null
pg_echo -c "UPDATE demo_sc_prices SET price = 12 WHERE product_id = 1;"
echo "primary: price $(pg_value "SELECT price FROM demo_sc_prices") | standby: price $(pg_replica -At -c "SELECT price FROM demo_sc_prices") (stale)"
pg_replica -c "SELECT pg_wal_replay_resume();" > /dev/null
sleep 0.3
echo "after pg_wal_replay_resume(): standby price $(pg_replica -At -c "SELECT price FROM demo_sc_prices")"
pause

step "S1. Under write load the standby lags behind: async against sync replication (pgbench TPC-B, 4 clients, 10 s)"
pg -c "CREATE DATABASE demo_scale;"
pgbench -i -q -s 5 demo_scale > /dev/null
sample_lag() {
  for _ in 1 2 3 4 5 6 7 8; do
    sleep 1
    pg -At -c "SELECT '    standby ' || sync_state || ': replay lag ' || coalesce(round(extract(epoch FROM replay_lag) * 1000, 1)::text, '0') || ' ms, '
      || pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn) || ' bytes of WAL not yet replayed' FROM pg_stat_replication;"
  done
}
for mode in asynchronous synchronous; do
  if [[ $mode == synchronous ]]; then
    pg -c "ALTER SYSTEM SET synchronous_standby_names = '*';" -c "SELECT pg_reload_conf();" > /dev/null
    sleep 1
  fi
  echo "$mode:"
  sample_lag &
  pgbench -c 4 -j 2 -T 10 demo_scale | grep -E '^tps' | sed 's/ (without initial connection time)//; s/^/    /'
  wait
done
pg -c "ALTER SYSTEM RESET synchronous_standby_names;" -c "SELECT pg_reload_conf();" > /dev/null
note "Every read on the standby may miss the commits of the last few milliseconds, which is why checkout reads the primary." \
  "Synchronous mode makes COMMIT wait for the standby: no committed order is lost on failover, at the cost of throughput."
pause

step "S1. PostgreSQL does not fail over by itself (throwaway primary and standby)"
docker run -d --name bkmart-demo-scale-pg-primary --network "$network" --network-alias postgres \
  -e POSTGRES_HOST_AUTH_METHOD=trust postgres:18.6 > /dev/null
wait_for_log bkmart-demo-scale-pg-primary 'ready to accept connections' 2
docker exec bkmart-demo-scale-pg-primary sh -c 'echo "host replication all all trust" >> "$PGDATA/pg_hba.conf"'
docker exec bkmart-demo-scale-pg-primary psql -U postgres -q -c "SELECT pg_reload_conf();" \
  -c "CREATE TABLE orders (id int PRIMARY KEY); INSERT INTO orders VALUES (1);" > /dev/null
docker run -d --name bkmart-demo-scale-pg-standby --network "$network" -e PGUSER=postgres \
  -v "$PWD/docker/postgres/replica-entrypoint.sh:/usr/local/bin/replica-entrypoint.sh:ro" \
  --entrypoint /usr/local/bin/replica-entrypoint.sh postgres:18.6 > /dev/null
wait_for_log bkmart-demo-scale-pg-standby 'ready to accept read-only connections' 1
standby() { docker exec bkmart-demo-scale-pg-standby psql -U postgres -At -c "$1" 2>&1; }
echo "standby: in recovery $(standby "SELECT pg_is_in_recovery()"), orders $(standby "SELECT count(*) FROM orders")"
docker kill bkmart-demo-scale-pg-primary > /dev/null
echo "primary killed"
sleep 3
echo "standby 3 s later: in recovery $(standby "SELECT pg_is_in_recovery()"); INSERT -> $(standby "INSERT INTO orders VALUES (2)")"
echo "SELECT pg_promote();  -- the manual step that Patroni automates"
standby "SELECT pg_promote()" > /dev/null
echo "after promotion: in recovery $(standby "SELECT pg_is_in_recovery()"); INSERT -> $(standby "INSERT INTO orders VALUES (2)"); orders $(standby "SELECT count(*) FROM orders")"
pause

step "Redis: a replica that lost its master keeps serving its old data (throwaway master and replica)"
docker run -d --name bkmart-demo-scale-redis-master --network "$network" redis:8.10.2 redis-server --repl-timeout 5 > /dev/null
docker run -d --name bkmart-demo-scale-redis-replica --network "$network" redis:8.10.2 \
  redis-server --replicaof bkmart-demo-scale-redis-master 6379 --repl-timeout 5 > /dev/null
master() { docker exec bkmart-demo-scale-redis-master redis-cli "$@"; }
replica() { docker exec bkmart-demo-scale-redis-replica redis-cli "$@" 2>&1; }
until [[ $(replica INFO replication | grep -c 'master_link_status:up') -eq 1 ]]; do sleep 0.3; done
master SET price:1 10 > /dev/null
sleep 0.3
echo "master SET price:1 10 -> replica GET price:1 = $(replica GET price:1)"
docker network disconnect "$network" bkmart-demo-scale-redis-replica
master SET price:1 12 > /dev/null
until [[ $(replica INFO replication | grep -c 'master_link_status:down') -eq 1 ]]; do sleep 0.5; done
echo "link cut, master SET price:1 12"
echo "replica: $(replica INFO replication | grep master_link_status | tr -d '\r'), GET price:1 = $(replica GET price:1) (stale)"
replica CONFIG SET replica-serve-stale-data no > /dev/null
echo "replica-serve-stale-data no -> GET price:1 = $(replica GET price:1)"
docker network connect "$network" bkmart-demo-scale-redis-replica
until [[ $(replica INFO replication | grep -c 'master_link_status:up') -eq 1 ]]; do sleep 0.3; done
echo "link restored -> GET price:1 = $(replica GET price:1)"
note "By default a Redis replica answers with possibly old data; with replica-serve-stale-data no it refuses instead."
pause

step "S2. Redis Cluster: six throwaway nodes, three masters with one replica each"
for node in 1 2 3 4 5 6; do
  docker run -d --name "bkmart-demo-scale-node-$node" --network "$network" redis:8.10.2 redis-server \
    --cluster-enabled yes --cluster-node-timeout 5000 --appendonly no --save "" > /dev/null
done
sleep 1
addresses=$(for node in 1 2 3 4 5 6; do printf '%s:6379 ' "$(ip_of "bkmart-demo-scale-node-$node")"; done)
# shellcheck disable=SC2086
docker exec bkmart-demo-scale-node-1 redis-cli --cluster create $addresses --cluster-replicas 1 --cluster-yes > /dev/null
until docker exec bkmart-demo-scale-node-1 redis-cli CLUSTER INFO | grep -q 'cluster_state:ok'; do sleep 0.5; done
# A replica that has not finished its first sync refuses to fail over (cluster-replica-validity-factor).
until [[ $(for node in 1 2 3 4 5 6; do docker exec "bkmart-demo-scale-node-$node" redis-cli INFO replication; done |
  grep -c 'master_link_status:up') -eq 3 ]]; do sleep 0.5; done
node_cli() { docker exec "bkmart-demo-scale-node-$1" redis-cli "${@:2}" 2>&1; }
container_of() { for node in 1 2 3 4 5 6; do if [[ $(ip_of "bkmart-demo-scale-node-$node") == "$1" ]]; then echo "$node"; fi; done; }
node_cli 1 CLUSTER NODES | awk '{split($2, a, "@"); print "    " a[1], ($3 ~ /master/ ? "master" : "replica"), $9}' | sort -k2
pause

step "S2. Every key belongs to one of 16,384 hash slots; a node redirects requests for slots it does not own"
for key in cart:1 cart:2 cart:3; do echo "CLUSTER KEYSLOT $key = $(node_cli 1 CLUSTER KEYSLOT "$key")"; done
echo "SET cart:1 on node 1 without cluster mode -> $(node_cli 1 SET cart:1 x)"
echo "same with redis-cli -c -> $(node_cli 1 -c SET cart:1 x)"
pause

step "S2. Multi-key commands need one slot; hash tags put related keys together"
echo "MSET cart:1 a cart:2 b -> $(node_cli 1 -c MSET cart:1 a cart:2 b)"
echo "MSET {user:42}:cart a {user:42}:session b -> $(node_cli 1 -c MSET '{user:42}:cart' a '{user:42}:session' b)" \
  "(both in slot $(node_cli 1 CLUSTER KEYSLOT '{user:42}:cart'))"
pause

step "S2. Automatic failover: kill the master that owns {user:42}, time until writes succeed again"
slot=$(node_cli 1 CLUSTER KEYSLOT '{user:42}:cart')
# Address of the live master that serves $slot, as seen by node $1.
slot_owner() {
  node_cli "$1" CLUSTER NODES | awk -v slot="$slot" '$3 ~ /master/ && $3 !~ /fail/ {
    for (i = 9; i <= NF; i++) { split($i, r, "-"); if (slot >= r[1] && slot <= (r[2] == "" ? r[1] : r[2])) { split($2, a, ":"); print a[1] } } }'
}
owner_ip=$(slot_owner 1)
victim=$(container_of "$owner_ip")
probe=$(( victim == 1 ? 2 : 1 ))
echo "master of slot $slot: node $victim ($owner_ip); killing it"
docker kill "bkmart-demo-scale-node-$victim" > /dev/null
started=$(date +%s.%N)
until new_owner=$(slot_owner "$probe") && [[ -n $new_owner && $new_owner != "$owner_ip" ]]; do sleep 0.2; done
echo "slot $slot served by $new_owner after $(awk -v s="$started" -v e="$(date +%s.%N)" 'BEGIN {printf "%.1f", e - s}') s (cluster-node-timeout 5 s)"
echo "SET {user:42}:cart through the cluster -> $(docker exec "bkmart-demo-scale-node-$(container_of "$new_owner")" redis-cli -c SET '{user:42}:cart' after-failover)"
node_cli "$probe" CLUSTER NODES | awk '$3 ~ /fail/ {split($2, a, "@"); print "    " a[1], "failed"} $3 ~ /master/ && $3 !~ /fail/ {split($2, a, "@"); print "    " a[1], "master", $9}'
note "The replica of the killed master was elected without any extra component; writes acknowledged by the old" \
  "master but not yet replicated would be lost, because replication is asynchronous."
