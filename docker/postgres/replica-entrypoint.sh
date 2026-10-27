#!/bin/sh
# First start: clone the primary, then run as a hot standby that streams its WAL.
set -e

if [ ! -s "$PGDATA/PG_VERSION" ]; then
  mkdir -p "$PGDATA"
  chown postgres:postgres "$PGDATA"
  chmod 700 "$PGDATA"
  until gosu postgres pg_isready -h postgres -U "$PGUSER" -q; do sleep 1; done
  gosu postgres pg_basebackup -h postgres -U "$PGUSER" -D "$PGDATA" --write-recovery-conf --wal-method=stream
fi

exec gosu postgres postgres
