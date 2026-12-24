set -eu
cd "$(dirname "$0")/../.."
# Use PostgreSQL 15+ from PATH. This launches a private fixture database.
d=$(mktemp -d /tmp/ms-test.XXXXXX)
initdb -D "$d/data" --auth=trust -E UTF8 --no-locale >/dev/null
pg_ctl -D "$d/data" -o "-k $d -h ''" -l "$d/pg.log" -w start || { cat "$d/pg.log"; exit 1; }
trap 'pg_ctl -D "$d/data" -w stop >/dev/null' EXIT
{
cat <<'SQL'
create schema storage;
create table storage.buckets(id text primary key,name text, public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text);
create function storage.foldername(text) returns text[] language sql as $$select string_to_array($1,'/')$$;
create table finops_events(id uuid default gen_random_uuid(),operation_id uuid,provider text,billing_scope text,stage text,started_at timestamptz default now(),gross_usd numeric,state text,counters jsonb);
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql as $$select null::uuid$$;
create table ingest_requests(id uuid primary key default gen_random_uuid(),user_id uuid,source_url text,platform text,status text,video_id uuid,video_title text,thumbnail text,updated_at timestamptz);
create table ingest_draft_products(ingest_request_id uuid,external_id text,name text,price text,provider text,affiliate_url text);
create table video_products(id uuid primary key default gen_random_uuid(),video_id uuid,name text,price text,image text,merchant_url text,affiliate_url text,provider text,sort_order int,catalog_product_id uuid,resolution_status text);
create table moderation_actions(ingest_request_id uuid,user_id uuid,action text,meta jsonb);
create table videos(id uuid primary key,collection_id uuid unique,embed_url text,video_title text,curator_id text,url text,thumbnail text,creator_name text,stash_score numeric,product_name text);
alter table videos enable row level security;
create table engagement_interaction_facts(id uuid,collection_id uuid,catalog_product_id uuid,interaction_type text);
SQL
head -41 supabase/migrations/20260728200000_product_intelligence_catalog.sql
cat supabase/migrations/20260806{000000,120000,210000}*.sql
echo 'grant select on all tables in schema public to anon,authenticated;'
cat supabase/migrations/{20261028140000_publication_concurrency,20261210070000_publication_ownership}.sql
cat supabase/migrations/20260811120000_cart_domain.sql
cat <<'SQL'
alter table cart_items add column discovered_product_id uuid, add column source_user_import_id uuid,
 add column source_content_source_id uuid, add column removed_at timestamptz, add column explicit_action_at timestamptz;
create table discovered_products(id uuid,catalog_product_id uuid,internal_status text);
create table user_imports(id uuid,user_id uuid,content_source_id uuid,hidden_at timestamptz);
create function import_work_assert() returns void language sql as $$select null::void$$;
SQL
sed -n '/^CREATE FUNCTION public.find_catalog_survivor/,/^CREATE FUNCTION public.find_cart_remap/{ /^CREATE FUNCTION public.find_cart_remap/!p; }' supabase/migrations/20261103120000_find_foundations.sql
cat supabase/migrations/20261224130000_creator_affiliate.sql supabase/migrations/20261224150000_creator_recovery.sql supabase/migrations/20261224170000_stash_creator_source.sql backend/tests/creatorAffiliate.sql
} > "$d/run.sql"
psql -h "$d" -X -q -v ON_ERROR_STOP=1 -d postgres -f "$d/run.sql" && echo 'SQL fixtures passed'
