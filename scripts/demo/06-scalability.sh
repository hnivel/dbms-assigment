#!/usr/bin/env bash
# Demo 06: Scalability (report Section 3.6, experiment S1 of Section 5.7).
#   S1 PostgreSQL streaming replication: replica state and lag, read-only standby, a write seen on the standby,
#      and pgbench throughput with asynchronous and synchronous replication
#   Redis master-replica replication: replication state, a write seen on the replica, read-only replica
# Redis Cluster (S2) needs six nodes and is not part of the shop's environment, so it is not repeated here.
# Uses the scratch table demo_sc_events, the database demo_scale and the Redis key demo:sc:greeting;
# synchronous replication is switched off again at the end.
source "$(dirname "$0")/lib.sh"
cleanup() {
  pg -c "ALTER SYSTEM RESET synchronous_standby_names;" -c "SELECT pg_reload_conf();" > /dev/null
  pg -c "DROP TABLE IF EXISTS demo_sc_events;" -c "DROP DATABASE IF EXISTS demo_scale;" > /dev/null
  redis_drop_demo_keys
}
trap cleanup EXIT

pgbench() { docker compose exec -T postgres sh -c 'exec pgbench -U "$POSTGRES_USER" "$@" 2>&1' pgbench "$@"; }
replication_state="SELECT application_name, client_addr, state, sync_state, write_lag, flush_lag, replay_lag FROM pg_stat_replication;"

title "06 Scalability"

step "S1. The primary streams its WAL to one standby"
pg_echo -c "$replication_state"
echo "standby in recovery mode: $(pg_replica -At -c "SELECT pg_is_in_recovery();")"
pause

step "S1. A write on the primary is visible on the standby"
pg_echo -c "CREATE TABLE demo_sc_events (id int PRIMARY KEY, created_at timestamptz DEFAULT clock_timestamp());
INSERT INTO demo_sc_events (id) VALUES (1);"
sleep 0.2
echo "on the standby:"
pg_replica -c "SELECT id, created_at FROM demo_sc_events;"
pause

step "S1. The standby only serves reads"
echo "INSERT INTO demo_sc_events (id) VALUES (2);  -- on the standby"
pg_replica -c "INSERT INTO demo_sc_events (id) VALUES (2);" 2>&1 || true
note "The shop sends product search to the standby and every write to the primary."
pause

step "S1. Throughput with asynchronous and synchronous replication (pgbench TPC-B, 4 clients, 10 s)"
pg -c "CREATE DATABASE demo_scale;"
pgbench -i -q -s 5 demo_scale | grep -E 'done' || true
for mode in asynchronous synchronous; do
  if [[ $mode == synchronous ]]; then
    pg -c "ALTER SYSTEM SET synchronous_standby_names = '*';" -c "SELECT pg_reload_conf();" > /dev/null
    sleep 1
  fi
  printf '%-13s ' "$mode:"
  pgbench -c 4 -j 2 -T 10 demo_scale | grep -E '^tps' | sed 's/ (without initial connection time)//'
  pg -At -c "SELECT '              standby ' || sync_state || ', replay lag ' || coalesce(replay_lag::text, '0') FROM pg_stat_replication;"
done
note "Synchronous mode waits for the standby before COMMIT returns: no loss on failover, lower throughput."
pause

step "Redis master-replica replication"
echo "master:  $(redis INFO replication | grep -E '^(role|connected_slaves|master_repl_offset):' | tr -d '\r' | paste -sd' ')"
echo "replica: $(redis_replica INFO replication | grep -E '^(role|master_link_status|slave_repl_offset):' | tr -d '\r' | paste -sd' ')"
redis SET demo:sc:greeting "written on the master" > /dev/null
sleep 0.2
echo "GET demo:sc:greeting on the replica: $(redis_replica GET demo:sc:greeting)"
echo "SET on the replica: $(redis_replica SET demo:sc:greeting changed 2>&1)"
note "Redis replicates asynchronously: the master replies before the replica has the write."
