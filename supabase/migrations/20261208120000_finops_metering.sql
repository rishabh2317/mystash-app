-- Phase 1 only. No wallet, deduction or provider configuration.
begin;
create table public.finops_operations (
  id uuid primary key, parent_id uuid, user_id uuid references auth.users on delete set null,
  kind text not null, action text not null, source_type text, capture_channel text,
  source_id uuid, admitted_at timestamptz not null default now(),
  outcome text, saved_count integer, published_collection_id uuid, outcome_at timestamptz
);
create index finops_operations_parent on public.finops_operations(parent_id);
create table public.finops_events (
  id uuid primary key, operation_id uuid not null references public.finops_operations,
  started_at timestamptz not null default clock_timestamp(), provider text not null, stage text not null,
  state text not null default 'pending' check (state in ('pending','observed','unknown')),
  queue_retry integer not null default 0, provider_retry integer not null default 0,
  billing_scope text not null, requested_model text, returned_model text, vendor_request_id text,
  http_status integer, duration_ms bigint, units jsonb not null default '{}', counters jsonb,
  check (jsonb_typeof(units)='object')
);
create index finops_events_operation on public.finops_events(operation_id,started_at);
create index finops_events_billing on public.finops_events(billing_scope,started_at,provider);
create table public.finops_prices (
  billing_scope text not null, provider text not null, model text not null default '',
  unit text not null, effective_at timestamptz not null, usd_per_unit numeric not null check(usd_per_unit>=0),
  primary key(billing_scope,provider,model,unit,effective_at)
);
-- 'default' denotes this installation's verified account bundle. Distinct credentials/tiers
-- need a separate scope and effective-dated rates. No retrospective application.
insert into public.finops_prices select 'default',provider,model,unit,'2026-12-08 00:00:00+00',rate
from (values
 ('places','','2DB9-E41E-AC2A',0.0096),('places','','FAA1-1118-93BE',0),('places','','0AF7-8463-1BC9',0.0021),
 ('cloud_vision','','text_detection',0.0015),('cloud_vision','','logo_detection',0.0015),
 ('serper','','query',0.001),('google_cse','','query',0.005),('tavily','','credit',0.008),
 ('openai','gpt-6-luna','input',0.00000010),('openai','gpt-6-luna','cached',0.00000001),
 ('openai','gpt-6-luna','output',0.00000050),
 ('gemini','gemini-3.5-flash-lite','input',0.00000030),('gemini','gemini-3.5-flash-lite','cached',0.00000003),
 ('gemini','gemini-3.5-flash-lite','output',0.00000250),('gemini','gemini-3.5-flash-lite','grounding',0.014)
) t(provider,model,unit,rate);
-- Idempotent export loads use an operator-generated stable billing line key. Preserve currency.
create table public.finops_billing_lines (
  billing_scope text not null, line_key text not null, billing_month date not null, provider text not null,
  unit text not null, quantity numeric not null, currency text not null, net_amount numeric not null,
  primary key(billing_scope,line_key)
);
-- Explicit operator manifest. Multiple benchmark runs may inspect the same fixtures independently.
create table public.finops_benchmark_members (
  run_id uuid not null, arm text not null, operation_id uuid not null references public.finops_operations,
  closed_at timestamptz, primary key(run_id,arm,operation_id)
);
create function public.finops_on_admission() returns trigger language plpgsql security definer
set search_path = pg_catalog,public as $$
begin
  if tg_table_name='user_imports' then
    insert into public.finops_operations(id,user_id,kind,action,source_type,source_id,capture_channel)
    values(new.id,new.user_id,'find','extract',new.platform,new.content_source_id,
           coalesce(new.capture_origin,case when new.platform='image' then 'image' else 'url' end))
    on conflict(id) do nothing;
  else
    insert into public.finops_operations(id,user_id,kind,action,source_type)
    values(new.id,new.user_id,'create','automatic',new.platform) on conflict(id) do nothing;
  end if;
  return new;
end $$;
create trigger finops_find_admission after insert on public.user_imports
for each row execute function public.finops_on_admission();
create trigger finops_create_admission after insert on public.ingest_requests
for each row execute function public.finops_on_admission();

-- A second intentional capture can attach to an existing import. HTTP receipt replay
-- does not insert another row. Never use client-generated capture IDs as global operation IDs.
alter table public.finops_operations add column capture_id uuid;
create unique index finops_capture_by_owner on public.finops_operations(user_id,capture_id) where capture_id is not null;
create function public.finops_on_capture() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
  if coalesce((new.reply->>'created')::boolean,false) then
    update public.finops_operations set capture_id=new.capture_id where id=new.import_id and user_id=new.user_id;
  else
    insert into public.finops_operations(id,parent_id,user_id,source_id,source_type,capture_channel,capture_id,kind,action)
    select gen_random_uuid(),i.id,i.user_id,i.content_source_id,i.platform,coalesce(i.capture_origin,'share'),
      new.capture_id,'find','attach' from public.user_imports i where i.id=new.import_id and i.user_id=new.user_id
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger finops_share_capture after insert on public.share_acceptance_receipts
for each row execute function public.finops_on_capture();

-- Delivery reconciliation has already observed the canonical result when it clears pending.
create function public.finops_on_delivery() returns trigger language plpgsql security definer
set search_path = pg_catalog,public as $$
declare result jsonb;
begin
  if exists(select 1 from public.finops_operations where id=new.id and outcome_at is null) then
    select m->'outcome' into result from public.find_outcome_memberships(new.user_id,array[new.id]) m;
    if result->>'category' in ('completed','attention') then
      update public.finops_operations set outcome=result->>'result',
        saved_count=(result->>'savedProducts')::integer+(result->>'savedPlaces')::integer,
        outcome_at=clock_timestamp() where id=new.id and outcome_at is null;
    end if;
  end if;
  return new;
end $$;
create trigger finops_find_delivery after update of find_delivery_pending on public.user_imports
for each row when(old.find_delivery_pending and not new.find_delivery_pending)
execute function public.finops_on_delivery();
create function public.finops_on_ingest_status() returns trigger language plpgsql security definer
set search_path = pg_catalog,public as $$
begin
  update public.finops_operations set outcome=new.status,outcome_at=clock_timestamp(),
    published_collection_id=case when new.status='published' then new.collection_id else published_collection_id end
  where id=new.id;
  return new;
end $$;
create trigger finops_create_outcome after update of status on public.ingest_requests
for each row when(new.status in ('ready_for_review','review_required','published','failed','rejected'))
execute function public.finops_on_ingest_status();

-- Freeze the tariff used for each receipt. A later price insertion must not rewrite
-- earlier costs. Unknown rates remain visible until an explicit reconciliation.
alter table public.finops_events add column gross_usd numeric not null default 0,
  add column price_complete boolean not null default false,
  add column price_versions jsonb not null default '{}';
create function public.finops_price_receipt() returns trigger language plpgsql
set search_path=pg_catalog,public as $$
begin
  select coalesce(sum(u.value::numeric*p.usd_per_unit),0),
    coalesce(bool_and(p.usd_per_unit is not null or u.value::numeric=0),true),
    coalesce(jsonb_object_agg(u.key,jsonb_build_object('effective_at',p.effective_at,'usd_per_unit',p.usd_per_unit)), '{}')
  into new.gross_usd,new.price_complete,new.price_versions
  from jsonb_each_text(new.units) u left join lateral (
    select usd_per_unit,effective_at from public.finops_prices p
    where p.billing_scope=new.billing_scope and p.provider=new.provider and p.unit=u.key
      and p.model=regexp_replace(coalesce(new.returned_model,new.requested_model,''),'-[0-9]{4}-[0-9]{2}-[0-9]{2}$','')
      and p.effective_at<=new.started_at order by effective_at desc limit 1
  ) p on true;
  return new;
end $$;
create trigger finops_price_receipt before insert or update of state,units on public.finops_events
for each row execute function public.finops_price_receipt();
create view public.finops_attempt_costs with (security_invoker=true) as
select e.*,e.gross_usd known_usd,e.state='observed' and e.price_complete as complete
from public.finops_events e;

-- Allocation inputs come from infrastructure invoices and measured attribution.
-- No row means unallocated. A known zero must be supplied explicitly.
create table public.finops_infra_allocations (
  operation_id uuid not null references public.finops_operations,
  component text not null, allocation_basis text not null, usd numeric not null check(usd>=0),
  primary key(operation_id,component)
);
create view public.finops_operation_provider_costs with (security_invoker=true) as
select operation_id,provider,count(*) attempts,count(*) filter(where queue_retry>0 or provider_retry>0) retry_attempts,
  sum(known_usd) gross_usd,count(*) filter(where not complete) unresolved_attempts,
  sum(duration_ms) cumulative_call_ms
from public.finops_attempt_costs where provider<>'local' group by operation_id,provider;
create view public.finops_operation_costs with (security_invoker=true) as
select o.*, (select sum(i.usd) from public.finops_infra_allocations i where i.operation_id=o.id) allocated_infra_usd,
  coalesce(p.gross_usd,0) gross_usd,coalesce(p.unresolved_attempts,0) unresolved_attempts,
  coalesce(p.attempts,0) attempts
from public.finops_operations o left join lateral (
  select sum(gross_usd) gross_usd,sum(attempts) attempts,sum(unresolved_attempts) unresolved_attempts
  from public.finops_operation_provider_costs where operation_id=o.id
) p on true;

do $$ declare t text; begin
 foreach t in array array['finops_operations','finops_events','finops_prices','finops_billing_lines','finops_benchmark_members','finops_infra_allocations'] loop
   execute format('alter table public.%I enable row level security',t);
   execute format('revoke all on public.%I from public,anon,authenticated',t);
   execute format('grant select,insert,update on public.%I to service_role',t);
 end loop;
end $$;
revoke all on public.finops_attempt_costs,public.finops_operation_costs,public.finops_operation_provider_costs from public,anon,authenticated;
grant select on public.finops_attempt_costs,public.finops_operation_costs,public.finops_operation_provider_costs to service_role;
revoke all on function public.finops_on_capture(),public.finops_price_receipt(),public.finops_on_admission(),public.finops_on_delivery(),public.finops_on_ingest_status() from public,anon,authenticated;
commit;
