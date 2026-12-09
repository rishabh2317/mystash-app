#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
dir="$(mktemp -d /private/tmp/mystash-library-XXXXXX)"
cleanup() { pg_ctl -D "$dir/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$dir"; }
trap cleanup EXIT
initdb -D "$dir/db" -U postgres -A trust >/dev/null
pg_ctl -D "$dir/db" -o "-k $dir -c listen_addresses=''" -l "$dir/postgres.log" -w start >/dev/null
db=(psql -X -qAt -h "$dir" -U postgres -d postgres -v ON_ERROR_STOP=1)
"${db[@]}" -c "CREATE TABLE public.users(id uuid PRIMARY KEY); CREATE TABLE public.content_sources(id uuid PRIMARY KEY);"
for migration in 20260925180000_connected_accounts 20260927123000_creator_library 20261210090000_creator_library_connection_fence; do
  "${db[@]}" -f "$root/supabase/migrations/$migration.sql"
done
owner=11111111-1111-4111-8111-111111111111
other=22222222-2222-4222-8222-222222222222
account=33333333-3333-4333-8333-333333333333
source_id=44444444-4444-4444-8444-444444444444
"${db[@]}" -c "INSERT INTO users VALUES ('$owner'),('$other'); INSERT INTO content_sources VALUES ('$source_id');
INSERT INTO connected_accounts(id,user_id,provider,platform_account_id) VALUES ('$account','$owner','youtube','synthetic');"
write_membership="INSERT INTO creator_library_memberships(user_id,connected_account_id,content_source_id)
  VALUES ('$owner','$account','$source_id') ON CONFLICT(connected_account_id,content_source_id)
  DO UPDATE SET availability='unavailable'"
"${db[@]}" -c "$write_membership"
expect_fenced() {
  if "${db[@]}" -c "$1" >"$dir/result" 2>&1; then return 1; fi
  grep -q 'Library connection changed' "$dir/result"
}
expect_fenced "UPDATE creator_library_memberships SET user_id='$other'"
# Begin the revocation, then signal the competing session with a local file
# before committing. A concurrent upsert must observe the committed revocation.
"${db[@]}" >"$dir/revoke" <<SQL &
BEGIN;
UPDATE connected_accounts SET status='revoked' WHERE id='$account';
\! touch "$dir/locked"
\! for i in \$(seq 1 200); do test -f "$dir/release" && break; sleep .05; done
COMMIT;
SQL
revoke_pid=$!
for ((attempt=0; attempt<200; attempt++)); do
  [[ -f "$dir/locked" ]] && break
  sleep 0.02
done
[[ -f "$dir/locked" ]]
PGAPPNAME=fixture_library_writer expect_fenced "$write_membership" &
writer_pid=$!
for ((attempt=0; attempt<100; attempt++)); do
  blocked="$("${db[@]}" -c "SELECT count(*) FROM pg_stat_activity WHERE application_name='fixture_library_writer' AND wait_event_type='Lock'")"
  [[ "$blocked" == 1 ]] && break
  sleep 0.02
done
touch "$dir/release"
[[ "$blocked" == 1 ]]
wait "$writer_pid"
wait "$revoke_pid"
[[ "$("${db[@]}" -c 'SELECT availability FROM creator_library_memberships')" == 'available' ]]
echo 'PASS active sync, owner fence and concurrent revocation preserve membership'
