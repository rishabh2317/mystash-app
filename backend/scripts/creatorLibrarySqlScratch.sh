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

# The collection and tag shells provide the preexisting columns consumed by
# the campaign and conversion migrations. Campaign tables use their real DDL.
"${db[@]}" <<'SQL'
ALTER TABLE users ADD COLUMN creator_status text DEFAULT 'ACTIVE';
CREATE TABLE collections(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),creator_id uuid,status text,deleted_at timestamptz);
CREATE TABLE catalog_products(id uuid PRIMARY KEY);
CREATE TABLE collection_product_tags(collection_id uuid,selection_source text,catalog_product_id uuid,merchant_url text);
CREATE TABLE content_source_products(attachment_source text);
SQL
"${db[@]}" -f "$root/supabase/migrations/20260928160000_brand_campaigns.sql"
"${db[@]}" -f "$root/supabase/migrations/20261210130000_creator_library_conversion.sql"
insert_draft="INSERT INTO collections(creator_id,status,library_source_id) VALUES ('$owner','draft','$source_id') ON CONFLICT DO NOTHING"
"${db[@]}" -c "$insert_draft" &
first=$!
"${db[@]}" -c "$insert_draft" &
second=$!
wait "$first"
wait "$second"
[[ "$("${db[@]}" -c 'SELECT count(*) FROM collections')" == 1 ]]
"${db[@]}" <<'SQL'
INSERT INTO catalog_products VALUES(gen_random_uuid());
INSERT INTO brands(name,slug) VALUES('Example','example');
INSERT INTO campaigns(brand_id,name,slug,status,eligibility) SELECT id,'Test','test','active','allowlist' FROM brands;
INSERT INTO campaign_products(campaign_id,catalog_product_id,sku,buy_url,name)
  SELECT c.id,p.id,'1','https://example.invalid/current','Product' FROM campaigns c,catalog_products p;
INSERT INTO campaign_creator_eligibility(campaign_id,user_id) SELECT c.id,t.creator_id FROM campaigns c,collections t;
SQL
tag="INSERT INTO collection_product_tags(collection_id,selection_source,catalog_product_id,merchant_url,campaign_product_id)
 SELECT t.id,'CAMPAIGN',p.catalog_product_id,'https://example.invalid/stale',p.id FROM collections t,campaign_products p"
"${db[@]}" -c "$tag"
[[ "$("${db[@]}" -c 'SELECT merchant_url FROM collection_product_tags')" == 'https://example.invalid/current' ]]
reject_offer() {
  if "${db[@]}" -c "$tag" >"$dir/offer-result" 2>&1; then return 1; fi
  grep -q 'Campaign offer unavailable' "$dir/offer-result"
}
"${db[@]}" -c "UPDATE campaigns SET ends_at=now()"
reject_offer
"${db[@]}" -c "UPDATE campaigns SET ends_at=NULL; DELETE FROM campaign_creator_eligibility"
reject_offer
echo 'PASS concurrent editable draft uniqueness, current offer URL, expiry and allowlist removal'
