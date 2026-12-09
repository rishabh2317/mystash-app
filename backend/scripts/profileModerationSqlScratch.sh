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
# Private tables outside the moderation schema use minimal disposable shells.
"${PSQL[@]}" <<'SQL'
CREATE TABLE public.cart_items(id uuid PRIMARY KEY,user_id uuid);
CREATE TABLE public.user_imports(id uuid);
CREATE TABLE public.ingest_requests(id uuid);
CREATE TABLE public.collection_media(id uuid);
CREATE TABLE public.public_stashes(id uuid);
CREATE TABLE public.user_place_save_sources(id uuid);
CREATE TABLE public.private_product_findings(id uuid);
CREATE SCHEMA storage;
CREATE TABLE storage.objects(id uuid,bucket_id text);
ALTER TABLE cart_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY cart_items_select_own ON cart_items FOR SELECT USING(user_id=auth.uid());
SQL
"${PSQL[@]}" -f "$ROOT/supabase/migrations/20261210160000_deleted_account_access.sql"
"${PSQL[@]}" <<'SQL'
INSERT INTO auth.users(id) VALUES('aaaaaaaa-0101-4000-8000-000000000001'),('aaaaaaaa-0101-4000-8000-000000000002');
SET ROLE authenticated;
SET request.jwt.claim.sub='aaaaaaaa-0101-4000-8000-000000000001';
DO $$ BEGIN IF mystash_session_allowed() IS NOT TRUE THEN RAISE EXCEPTION 'Bootstrap denied';END IF; END $$;
RESET ROLE;
INSERT INTO users(id) VALUES('aaaaaaaa-0101-4000-8000-000000000001'),('aaaaaaaa-0101-4000-8000-000000000002');
INSERT INTO cart_items VALUES(gen_random_uuid(),'aaaaaaaa-0101-4000-8000-000000000001'),(gen_random_uuid(),'aaaaaaaa-0101-4000-8000-000000000002');
SET ROLE authenticated;
DO $$ BEGIN IF (SELECT count(*) FROM cart_items)<>1 THEN RAISE EXCEPTION 'Owner scope'; END IF; END $$;
SELECT set_profile_block('aaaaaaaa-0101-4000-8000-000000000002',true);
RESET ROLE;
UPDATE users SET account_status='DELETED',deleted_at=now() WHERE id='aaaaaaaa-0101-4000-8000-000000000001';
SET ROLE authenticated;
DO $$ BEGIN
 IF mystash_session_allowed() OR EXISTS(SELECT FROM cart_items) OR EXISTS(SELECT FROM my_blocked_accounts(NULL))
 THEN RAISE EXCEPTION 'Deleted session admitted'; END IF;
 BEGIN PERFORM set_profile_block('aaaaaaaa-0101-4000-8000-000000000002',false); RAISE EXCEPTION 'Revoked write admitted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET request.jwt.claim.sub='aaaaaaaa-0101-4000-8000-000000000002';
DO $$ BEGIN IF mystash_session_allowed() IS NOT TRUE OR (SELECT count(*) FROM cart_items)<>1
 THEN RAISE EXCEPTION 'Another account was affected';END IF;END $$;
SQL
echo 'PASS authenticated bootstrap, private reads, moderation and independent owner after account deletion'
