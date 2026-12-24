begin;
alter table public.ingest_draft_products add column creator_state text check (
  creator_state is null or (provider='manual' and creator_state in
    ('merchant','stale','sold_out','edited','pending_limited','pending_blocked','pending_timeout','pending_transient','pending_incomplete')));
create table public.creator_product_aliases (
 identity text primary key check(identity ~ '^[0-9a-f]{64}$'),
 canonical_url text not null check(canonical_url ~ '^https?://'),
 seen_at timestamptz not null default now()
);
create index creator_alias_recency on public.creator_product_aliases(seen_at);
alter table public.creator_product_aliases enable row level security;
revoke all on public.creator_product_aliases from public,anon,authenticated;
grant select,insert,update,delete on public.creator_product_aliases to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('creator-products','creator-products',true,3145728,array['image/jpeg']);
create policy creator_product_images_insert on storage.objects for insert to authenticated
with check(bucket_id='creator-products' and (storage.foldername(name))[1]=auth.uid()::text
 and name ~ '^[0-9a-f-]+/[a-z0-9_-]+\.jpg$');

-- Aggregate local counters only. Sum operation spend once, even for multi-link batches.
create view public.creator_extraction_daily with (security_invoker=true) as
with ops as (
 select operation_id, (min(started_at) at time zone 'UTC')::date as day,
        sum(gross_usd) as spend, count(*) filter(where state<>'observed') as unsettled
 from public.finops_events where started_at>=now()-interval '30 days'
 group by operation_id
), samples as (
 select o.*, e.counters as c, row_number() over(partition by operation_id order by e.started_at,e.id) as ordinal
 from ops o join public.finops_events e using(operation_id)
 where e.stage='creator_preview'
)
select day,count(*) as links,
 round(avg((c->>'success')::int)*100,1) as success_pct,
 round(avg((c->>'quality')::int),1) as avg_quality,
 percentile_disc(0.5) within group(order by (c->>'ms')::int) as p50_ms,
 percentile_disc(0.95) within group(order by (c->>'ms')::int) as p95_ms,
 count(*) filter(where c?'blocked') as blocked,count(*) filter(where c?'limited') as limited,
 count(*) filter(where c?'incomplete') as incomplete,count(*) filter(where c?'gone') as gone,
 count(*) filter(where c?'timeout') as timeouts,count(*) filter(where c?'stale') as stale,
 sum(spend) filter(where ordinal=1) as operation_gross_usd,
 sum(unsettled) filter(where ordinal=1) as unsettled_events
from samples group by day;
revoke all on public.creator_extraction_daily from public,anon,authenticated;
grant select on public.creator_extraction_daily to service_role;
commit;
