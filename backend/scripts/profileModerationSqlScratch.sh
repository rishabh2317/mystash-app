#!/usr/bin/env bash
# Isolated local Postgres only. Never reads application credentials or connects remotely.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
for bin in initdb pg_ctl psql; do command -v "$bin" >/dev/null || exit 2; done
DIR="$(mktemp -d "${TMPDIR:-/tmp}/mystash-engagement-pg.XXXXXX")"
PORT="${MODERATION_SCRATCH_PG_PORT:-55447}"
cleanup() { pg_ctl -D "$DIR/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT
initdb -D "$DIR/data" -U postgres -A trust >/dev/null
pg_ctl -D "$DIR/data" -o "-p $PORT -k $DIR -c listen_addresses=''" -l "$DIR/log" -w start >/dev/null
export PGOPTIONS='-c client_min_messages=warning'
PSQL=(psql -h "$DIR" -p "$PORT" -U postgres -X -q -v ON_ERROR_STOP=1)
"${PSQL[@]}" -f "$ROOT/backend/scripts/sql/engagement_fixture.sql"
"${PSQL[@]}" -f "$ROOT/supabase/migrations/20260807120000_engagement_domain.sql"
"${PSQL[@]}" -f "$ROOT/supabase/migrations/20260908120000_reel_likes.sql"
"${PSQL[@]}" -f "$ROOT/supabase/migrations/20261027120000_engagement_atomic_foundations.sql"

"${PSQL[@]}" <<'SQL'
alter table public.users add column username text;
alter table public.collections enable row level security;
create policy fixture_read_collections on public.collections for select using(true);
create function auth.uid() returns uuid language sql stable as $$select current_setting('request.jwt.claim.sub', true)::uuid$$;
alter function public.engagement_commit(jsonb) rename to engagement_commit_v1;
SQL
"${PSQL[@]}" -f "$ROOT/supabase/migrations/20261203120000_profile_moderation.sql"
"${PSQL[@]}" -f "$ROOT/backend/scripts/sql/profile_moderation_checks.sql"
echo 'Profile moderation database checks passed'
