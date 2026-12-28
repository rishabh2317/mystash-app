#!/usr/bin/env bash
set -eu
# Private, disposable Redis. No network listener or production credentials.
dir=$(mktemp -d /tmp/find-worker.XXXXXX)
export FIND_REPLAY_SOCKET="$dir/socket"
redis-server --port 0 --unixsocket "$FIND_REPLAY_SOCKET" --dir "$dir" --save '' --appendonly no >"$dir/redis.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT
for i in {1..50}; do
  test -S "$FIND_REPLAY_SOCKET" && break
  sleep .1
done
test -S "$FIND_REPLAY_SOCKET" || { cat "$dir/redis.log"; exit 1; }
FINOPS_METERING_ENABLED=false MYSTASH_TOKEN_PILOT_ENABLED=false LOG_LEVEL=error npm run find:replay
