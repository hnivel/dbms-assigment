#!/usr/bin/env bash
# Demo 06: Scalability (report Section 3.6, experiments S1 and S2 of Section 5.7).
#   S1 a stale read on the shop's standby while replay is paused, and a manual failover (pg_promote)
#      on a throwaway primary and standby
#   S2 automatic failover of a Redis Cluster on six throwaway nodes
# The shop's standby is only read and paused for replay, and resumed at the end.
# Throwaway containers are named bkmart-demo-scale-*.
source "$(dirname "$0")/lib.sh"
network=bkmart-demo-scale
cleanup() {
  pg_replica -c "SELECT pg_wal_replay_resume();" > /dev/null 2>&1 || true
  pg -c "DROP TABLE IF EXISTS demo_sc_prices;" > /dev/null
  docker ps -aq --filter "name=bkmart-demo-scale-" | xargs -r docker rm -f -v > /dev/null
  docker network rm "$network" > /dev/null 2>&1 || true
}
trap cleanup EXIT

ip_of() { docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$1"; }
wait_for_log() { until [[ $(docker logs "$1" 2>&1 | grep -c "$2") -ge $3 ]]; do sleep 0.3; done; }

title "06 Scalability"
docker network create "$network" > /dev/null

step "S1. Stale read: the shop's standby answers with the old value until it replays the change"
pg -c "SELECT application_name, state, sync_state, replay_lag FROM pg_stat_replication;"
echo "standby in recovery mode: $(pg_replica -At -c "SELECT pg_is_in_recovery();")"
pg -c "CREATE TABLE demo_sc_prices (product_id int PRIMARY KEY, price int); INSERT INTO demo_sc_prices VALUES (1, 10);"
sleep 0.3
echo "SELECT pg_wal_replay_pause();  -- on the standby, to make a lagging replica visible"
pg_replica -c "SELECT pg_wal_replay_pause();" > /dev/null
pg_echo -c "UPDATE demo_sc_prices SET price = 12 WHERE product_id = 1;"
echo "primary: price $(pg_value "SELECT price FROM demo_sc_prices") | standby: price $(pg_replica -At -c "SELECT price FROM demo_sc_prices") (stale)"
pg_replica -c "SELECT pg_wal_replay_resume();" > /dev/null
sleep 0.3
echo "after pg_wal_replay_resume(): standby price $(pg_replica -At -c "SELECT price FROM demo_sc_prices")"
note "Every read on the standby may miss the latest commits, so the shop sends only product search there;" \
  "writes and checkout reads go to the primary."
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

step "S2. Redis Cluster fails over by itself (six throwaway nodes, three masters with one replica each)"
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
names=$(for node in 1 2 3 4 5 6; do echo "$(ip_of "bkmart-demo-scale-node-$node") node-$node"; done)
name_of() { awk -v ip="$1" '$1 == ip {print $2}' <<< "$names"; }
# One line per live master with its slots and replicas, as node $1 sees the cluster, then the failed nodes.
cluster_table() {
  node_cli "$1" CLUSTER NODES | awk -v names="$names" '
    BEGIN { n = split(names, line, "\n"); for (i = 1; i <= n; i++) { split(line[i], f, " "); name[f[1]] = f[2] } }
    { split($2, a, ":"); node[$1] = name[a[1]]; flags[$1] = $3; master[$1] = $4
      slots[$1] = ""; for (i = 9; i <= NF; i++) slots[$1] = slots[$1] " " $i }
    END {
      for (id in node) if (flags[id] ~ /master/ && flags[id] !~ /fail/) {
        replicas = ""; for (r in node) if (master[r] == id && flags[r] !~ /fail/) replicas = replicas " " node[r]
        printf "1    %s  master  slots%-13s  replica:%s\n", node[id], slots[id], (replicas == "" ? " none" : replicas)
      }
      for (id in node) if (flags[id] ~ /fail/) printf "2    %s  failed\n", node[id]
    }' | sort | cut -c2-
}
key=cart:42
slot=$(node_cli 1 CLUSTER KEYSLOT "$key")
# Address of the live master that serves $slot, as seen by node $1.
slot_owner() {
  node_cli "$1" CLUSTER NODES | awk -v slot="$slot" '$3 ~ /master/ && $3 !~ /fail/ {
    for (i = 9; i <= NF; i++) { split($i, r, "-"); if (slot >= r[1] && slot <= (r[2] == "" ? r[1] : r[2])) { split($2, a, ":"); print a[1] } } }'
}
echo "Before:"
cluster_table 1
owner_ip=$(slot_owner 1)
victim=$(name_of "$owner_ip")
probe=$([[ $victim == node-1 ]] && echo 2 || echo 1)
echo
echo "$key is in slot $slot, which $victim serves. Killing $victim."
docker kill "bkmart-demo-scale-$victim" > /dev/null
started=$(date +%s.%N)
until new_owner=$(slot_owner "$probe") && [[ -n $new_owner && $new_owner != "$owner_ip" ]]; do sleep 0.2; done
elapsed=$(awk -v s="$started" -v e="$(date +%s.%N)" 'BEGIN {printf "%.1f", e - s}')
echo "Result: $(name_of "$new_owner") took over slot $slot after $elapsed s; SET $key -> $(node_cli "${probe}" -c SET "$key" after-failover)"
echo
echo "After:"
cluster_table "$probe"
note "The replica of the killed master was elected without any extra component (cluster-node-timeout 5 s plus the election)." \
  "Writes the old master acknowledged but had not yet sent to its replica would be lost: replication is asynchronous."
