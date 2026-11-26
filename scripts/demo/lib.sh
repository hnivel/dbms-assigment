# shellcheck shell=bash
# Shared helpers for the database demos. Source it from a demo script; never run it directly.
# The demos talk to the containers of docker-compose.yml, so start them first with `pnpm db:up`.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

# The demos share the scratch objects demo_* and demo:*, and each one drops them on exit.
demo_pid_file="${TMPDIR:-/tmp}/bkmart-demo.pid"
if [[ -f $demo_pid_file ]] && kill -0 "$(cat "$demo_pid_file")" 2> /dev/null; then
  echo "Another demo is running (PID $(cat "$demo_pid_file")); stop it before starting a new one." >&2
  exit 1
fi
echo $$ > "$demo_pid_file"

docker compose exec -T postgres true 2>/dev/null || {
  echo "The databases are not running. Start them with: pnpm db:up" >&2
  exit 1
}

# psql authenticates over the container's local socket, so no password is needed.
pg() { docker compose exec -T postgres sh -c 'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X -q "$@" 2>&1' psql "$@"; }
pg_echo() { pg --echo-queries "$@"; }
pg_value() { pg -At -c "$1"; }
# EXPLAIN ANALYZE without the lines that only add noise on a slide.
explain() { pg -c "EXPLAIN (ANALYZE, COSTS OFF, BUFFERS OFF) $1" | grep -v -E '^\s*(Planning Time|Rows Removed by|Heap Blocks|\(|QUERY PLAN|-+$)'; }
pg_replica() {
  local database
  database=$(docker compose exec -T postgres printenv POSTGRES_DB | tr -d '\r')
  docker compose exec -T -e PGDATABASE="$database" postgres-replica sh -c 'exec psql -U "$PGUSER" -X -q "$@"' psql "$@"
}
redis() { docker compose exec -T redis redis-cli "$@"; }
redis_replica() { docker compose exec -T redis-replica redis-cli "$@"; }

# Calls and total microseconds of one Redis command so far, from INFO commandstats.
redis_cmdstat() { redis INFO commandstats | tr -d '\r' | awk -F'[:,=]' -v name="cmdstat_${1,,}" 'tolower($1) == name {print $3, $5}'; }
# Average server-side microseconds per call of the Redis command named in $1 while the rest runs.
redis_usec_per_call() {
  local command=$1 before after
  shift
  before=$(redis_cmdstat "$command")
  "$@" > /dev/null
  after=$(redis_cmdstat "$command")
  awk -v b="${before:-0 0}" -v a="$after" 'BEGIN { split(b, x, " "); split(a, y, " "); printf "%.2f", (y[2] - x[2]) / (y[1] - x[1]) }'
}
# Server-side microseconds of one Redis command, e.g. redis_time_us ZREVRANK bestsellers 42.
redis_time_us() { redis_usec_per_call "$1" redis "$@"; }

title() { printf '\n\033[1;35m######## %s ########\033[0m\n' "$*"; }
step() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
note() { printf '\033[0;33m    %s\033[0m\n' "$@"; }
pause() {
  [[ -n ${DEMO_NO_PAUSE:-} ]] && return
  read -r -p $'\n[Enter] next step ' _
}

# Removes every key created by a demo; the shop never uses the demo: prefix.
redis_drop_demo_keys() {
  redis EVAL "local n = 0 for _, key in ipairs(redis.call('KEYS', 'demo:*')) do n = n + redis.call('DEL', key) end return n" 0 > /dev/null
}
