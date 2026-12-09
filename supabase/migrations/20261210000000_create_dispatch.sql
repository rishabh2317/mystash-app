begin;

-- A row is created only by an opted-in writer. Installing the migration never
-- starts historical jobs or opts manual collections into extraction.
create table public.create_dispatch (
  ingest_id uuid primary key references public.ingest_requests(id) on delete cascade,
  generation uuid not null unique default gen_random_uuid(),
  trace_id uuid not null,
  child_id uuid references public.token_child_work(id),
  state text not null check (state in ('preparing','pending','running','complete','review')),
  attempts integer not null default 0,
  runner uuid,
  next_delivery timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index create_dispatch_due on public.create_dispatch(next_delivery) where state='pending';
alter table public.create_dispatch enable row level security;
revoke all on public.create_dispatch from public, anon, authenticated;
grant select on public.create_dispatch to service_role;

-- Serialize the legacy URL-based replay window, including the first request
-- from clients without an idempotency key. Preparation does no provider work.
create function public.create_dispatch_prepare(p_user uuid,p_url text,p_original text,p_platform text,
                                               p_title text,p_thumbnail text,p_trace uuid,p_receipt uuid default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare i ingest_requests; d create_dispatch;
begin
  if p_receipt is not null then
    perform 1 from create_action_receipts where user_id=p_user and attempt=p_receipt for update;
    if not found then raise exception 'Create receipt unavailable'; end if;
    select * into i from ingest_requests where id=p_receipt and user_id=p_user for update;
  else
    perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || p_url,0));
    select * into i from ingest_requests where user_id=p_user and source_url in (p_url,p_original)
      and status in ('draft','processing','ready_for_review','review_required','failed')
      and created_at>=now()-interval '24 hours' order by created_at desc,id desc limit 1 for update;
  end if;
  if i.id is null then
    insert into ingest_requests(id,user_id,source_url,platform,status,stash_score,video_title,thumbnail)
      values(coalesce(p_receipt,gen_random_uuid()),p_user,p_url,p_platform,'processing',4.5,p_title,p_thumbnail) returning * into i;
    insert into create_dispatch(ingest_id,trace_id,state) values(i.id,p_trace,'preparing');
  elsif i.collection_id is null and i.status='processing' then
    select * into d from create_dispatch where ingest_id=i.id for update;
    if d.state='preparing' and d.updated_at < now()-interval '2 minutes' then
      update create_dispatch set trace_id=p_trace,updated_at=now() where ingest_id=i.id;
    elsif d.state is null and i.created_at<now()-interval '2 minutes' then
      insert into create_dispatch(ingest_id,trace_id,state) values(i.id,p_trace,'preparing');
    else
      return jsonb_build_object('busy',true);
    end if;
  else
    return jsonb_build_object('id',i.id,'existing',true,'status',i.status,'collection_id',i.collection_id);
  end if;
  return jsonb_build_object('id',i.id,'existing',false);
end $$;

-- Linking the new collection and admitting its extraction commit together.
-- A duplicate with no collection cannot acknowledge another writer's unfinished setup.
create function public.create_dispatch_admit(p_ingest uuid, p_trace uuid, p_collection uuid,
                                             p_retry boolean, p_pilot boolean)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare i ingest_requests; d create_dispatch; g uuid := gen_random_uuid(); child uuid; wallet_state text;
begin
  select * into strict i from ingest_requests where id=p_ingest for update;
  select * into d from create_dispatch where ingest_id=p_ingest for update;
  if d.state='preparing' and (d.trace_id<>p_trace or p_collection is null) then raise exception 'setup ownership changed'; end if;
  if p_collection is not null and i.collection_id is not null and p_collection<>i.collection_id then raise exception 'collection changed'; end if;
  if d.state='review' then raise exception 'dispatch requires reconciliation'; end if;
  if d.state in ('running','pending') then return d.generation; end if;
  if p_retry and i.status='failed' then
    update ingest_requests set status='processing',updated_at=now() where id=p_ingest;
  elsif i.status<>'processing' then
    if d.state='complete' then return d.generation; end if;
    raise exception 'ingest is no longer processing';
  end if;
  if p_collection is not null and i.collection_id is null then
    update ingest_requests set collection_id=p_collection,updated_at=now() where id=p_ingest;
  elsif i.collection_id is null or (p_collection is not null and i.collection_id<>p_collection) then
    raise exception 'ingest collection not ready';
  end if;
  if p_pilot then
    select state into wallet_state from token_jobs where id=p_ingest and mode='enforce' for update;
    if p_retry and wallet_state in ('held','released') then wallet_state:=token_reserve(p_ingest,true); end if;
    if wallet_state is not null and wallet_state<>'reserved' then
      update ingest_requests set status='failed',updated_at=now() where id=p_ingest;
      delete from create_dispatch where ingest_id=p_ingest and state='preparing';
      return null;
    end if;
  end if;
  if p_pilot and token_open_child(g,p_ingest,'create-dispatch','ingest-'||g) then child:=g; end if;
  insert into create_dispatch(ingest_id,generation,trace_id,child_id,state)
  values(p_ingest,g,p_trace,child,'pending')
  on conflict(ingest_id) do update set generation=excluded.generation,trace_id=excluded.trace_id,
    child_id=excluded.child_id,state='pending',attempts=0,runner=null,next_delivery=now(),updated_at=now();
  return g;
end $$;

-- A relay crash before or after Redis accepts is harmless. Redelivery has a
-- stable job ID, and the row stays eligible until a consumer actually starts.
create function public.create_dispatch_due() returns setof public.create_dispatch
language sql security definer set search_path=pg_catalog,public as $$
  with due as (select ingest_id from create_dispatch where state='pending' and next_delivery<=now()
    order by next_delivery, ingest_id limit 16 for update skip locked)
  update create_dispatch d set next_delivery=now()+interval '30 seconds'
    from due where d.ingest_id=due.ingest_id returning d.*
$$;

create function public.create_dispatch_start(p_ingest uuid,p_generation uuid,p_runner uuid,p_attempt integer)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare d create_dispatch;
begin
  select * into d from create_dispatch where ingest_id=p_ingest for update;
  if not found or d.generation<>p_generation or d.state<>'pending' or d.attempts<>p_attempt then return false; end if;
  if d.child_id is not null and not exists(select from token_child_work where id=d.child_id and finished_at is null)
     then raise exception 'dispatch child closed'; end if;
  update create_dispatch set state='running',runner=p_runner,attempts=attempts+1,updated_at=now() where ingest_id=p_ingest;
  return true;
end $$;

create function public.create_dispatch_end(p_ingest uuid,p_generation uuid,p_runner uuid,p_failed boolean)
returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare d create_dispatch; current_status text; new_state text;
begin
  select status into current_status from ingest_requests where id=p_ingest for update;
  select * into d from create_dispatch where ingest_id=p_ingest for update;
  if not found or d.generation<>p_generation or d.runner is distinct from p_runner or d.state not in ('running','review')
    then return 'stale'; end if;
  if current_status<>'processing' then new_state:='complete';
  elsif p_failed and d.attempts<3 then new_state:='pending';
  else
    update ingest_requests set status='failed',updated_at=now() where id=p_ingest;
    new_state:='complete';
  end if;
  update create_dispatch set state=new_state,runner=null,next_delivery=now()+interval '4 seconds',updated_at=now() where ingest_id=p_ingest;
  if new_state='complete' and d.child_id is not null then
    update token_child_work set finished_at=now() where id=d.child_id and finished_at is null;
  end if;
  return new_state;
end $$;

-- A pre-migration delivery keeps its original admission, including its child
-- reservation. Moving the child to this dispatcher transfers cleanup ownership.
create function public.create_dispatch_legacy(p_ingest uuid,p_trace uuid,p_child uuid,p_attempt integer)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare g uuid;
begin
  perform 1 from ingest_requests where id=p_ingest and status in ('processing','draft') for update;
  if not found then return null; end if;
  insert into create_dispatch(ingest_id,trace_id,state,child_id,attempts)
    values(p_ingest,p_trace,'pending',p_child,p_attempt) on conflict do nothing returning generation into g;
  if g is not null and p_child is not null then
    update token_child_work set queue_name='create-dispatch' where id=p_child and finished_at is null;
    if not found then raise exception 'dispatch child closed'; end if;
  end if;
  return g;
end $$;

-- If the runner disappears after it may have called a paid provider, surface an
-- explicit reconciliation state instead of spending the reservation twice.
create index create_dispatch_running on public.create_dispatch(updated_at) where state='running';
create function public.create_dispatch_heartbeat(p_ingest uuid,p_runner uuid)
returns void language sql security definer set search_path=pg_catalog,public as $$
  update create_dispatch set updated_at=now() where ingest_id=p_ingest and runner=p_runner and state='running'
$$;
create function public.create_dispatch_expired() returns setof uuid
language sql security definer set search_path=pg_catalog,public as $$
  with stale as (select ingest_id from create_dispatch where state='running'
     and updated_at<now()-interval '5 minutes' order by updated_at limit 16 for update skip locked)
  update create_dispatch d set state='review',updated_at=now() from stale
    where d.ingest_id=stale.ingest_id returning d.ingest_id
$$;
revoke all on function public.create_dispatch_prepare(uuid,text,text,text,text,text,uuid,uuid),public.create_dispatch_admit(uuid,uuid,uuid,boolean,boolean),
 public.create_dispatch_due(),public.create_dispatch_start(uuid,uuid,uuid,integer),
 public.create_dispatch_end(uuid,uuid,uuid,boolean),public.create_dispatch_legacy(uuid,uuid,uuid,integer),public.create_dispatch_heartbeat(uuid,uuid),public.create_dispatch_expired() from public,anon,authenticated;
grant execute on function public.create_dispatch_prepare(uuid,text,text,text,text,text,uuid,uuid),public.create_dispatch_admit(uuid,uuid,uuid,boolean,boolean),
 public.create_dispatch_due(),public.create_dispatch_start(uuid,uuid,uuid,integer),
 public.create_dispatch_end(uuid,uuid,uuid,boolean),public.create_dispatch_legacy(uuid,uuid,uuid,integer),public.create_dispatch_heartbeat(uuid,uuid),public.create_dispatch_expired() to service_role;
commit;
