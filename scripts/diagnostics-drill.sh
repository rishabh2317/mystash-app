#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
node --import ./backend/node_modules/tsx/dist/loader.mjs --test scripts/crashDiagnostics.test.cjs
(
 cd backend
 node --import tsx --test src/diagnostics/ingestionProgress.test.ts
)
fixture=$(mktemp -d /private/tmp/mystash-crash-drill.XXXXXX)
redis-server --port 0 --unixsocket "$fixture/redis.sock" --unixsocketperm 700 --dir "$fixture" --save '' --appendonly no >"$fixture/redis.log" 2>&1 &
redis_pid=$!
trap 'kill "$redis_pid" 2>/dev/null || true; wait "$redis_pid" 2>/dev/null || true; rm -rf "$fixture"' EXIT
for attempt in {1..50}; do
  if [ -S "$fixture/redis.sock" ]; then break; fi
  sleep 0.1
done
(cd backend && node --import tsx scripts/diagnosticsWorkerDrill.ts "$fixture/redis.sock")
