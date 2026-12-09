begin;

-- Link each new final ledger entry directly to its reservation. Existing
-- balances and history require no rewrite, including reservations in flight.
alter table public.token_entries
  add column reservation_entry_id bigint references public.token_entries(id),
  add column verified_usd numeric,
  add column unresolved_receipts bigint;
create unique index token_one_final_per_reservation on public.token_entries(reservation_entry_id)
  where reservation_entry_id is not null;
create index token_operation_reservation on public.token_entries(operation_id,id desc)
  where reason='reservation';
alter table public.token_jobs add column settlement_check_after timestamptz;
create index token_wallet_refill_due on public.token_wallets(next_refill,user_id);
create index token_reserved_check on public.token_jobs(settlement_check_after nulls first,expires_at)
  where state='reserved';

-- token_finish already holds the wallet and job locks and checks open children.
-- This internal function has no service-role grant.
create or replace function public.token_finish_drained(p_op uuid) returns text
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  j token_jobs; w token_wallets; p token_policies; o finops_operations;
  known numeric; pending bigint; unresolved bigint; calls bigint; reused boolean;
  cost bigint := 0; daily_return bigint; extra_return bigint; reservation bigint;
begin
  select * into strict j from token_jobs where id=p_op;
  if j.state<>'reserved' then return j.state; end if;
  select * into strict w from token_wallets where user_id=j.user_id;
  select * into strict p from token_policies where version=j.policy;
  select * into strict o from finops_operations where id=p_op;
  with recursive tree(id) as (
    select p_op union select c.id from tree t join finops_operations c on c.parent_id=t.id
    where c.kind<>'presentation' and not exists(select from token_jobs own where own.id=c.id)
  )
  select coalesce(sum(e.gross_usd) filter(where e.provider<>'local' and e.complete),0),
    count(*) filter(where e.provider<>'local' and e.state='pending'),
    count(*) filter(where e.provider<>'local' and not e.complete),
    count(*) filter(where e.provider<>'local'),
    coalesce(bool_or(e.provider='local' and e.stage='source_reuse' and e.counters->>'ready'='1'),false)
  into known,pending,unresolved,calls,reused
  from tree join finops_attempt_costs e on e.operation_id=tree.id and e.started_at>=j.receipt_after;

  if (o.outcome_at is null or pending>0) and j.expires_at>now() then return j.state; end if;
  if o.outcome_at is not null and (o.outcome in ('found','ready_for_review','published','review_required','completed')
      or (o.outcome='partial' and p.charge_partial) or (o.outcome='empty' and p.charge_empty)) then
    cost=least(j.quote,case when calls=0 and reused then p.cache_fee
      else ceil(known*1000000*p.allowance/p.allowance_usd_micros) end);
  end if;
  daily_return=case when j.period_start=w.period_start then greatest(j.daily_hold-cost,0) else 0 end;
  extra_return=j.extra_hold-greatest(cost-j.daily_hold,0);
  select id into strict reservation from token_entries where operation_id=p_op and reason='reservation'
    order by id desc limit 1;
  update token_wallets set daily=daily+daily_return,extra=extra+extra_return where user_id=w.user_id;
  update token_jobs set state=case when cost>0 then 'settled' else 'released' end,
    charged=cost,finished_at=clock_timestamp(),settlement_check_after=null where id=p_op returning * into j;
  insert into token_entries(user_id,operation_id,reason,daily_delta,extra_delta,note,
                           reservation_entry_id,verified_usd,unresolved_receipts)
    values(w.user_id,p_op,j.state,daily_return,extra_return,'charged='||cost,reservation,known,unresolved);
  return j.state;
end $$;

-- A lost Redis connection must not stop unrelated wallets from settling.
-- Durable child ownership is checked again inside token_finish under lock.
create or replace function public.token_sweep() returns void
language plpgsql security definer set search_path=pg_catalog,public as $$
declare r record;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('mystash-token-sweep',0)) then return; end if;
  for r in select user_id from token_wallets where next_refill<=now() order by next_refill,user_id limit 100 loop
    perform token_refresh(r.user_id);
  end loop;
  for r in select j.id from token_jobs j join finops_operations o on o.id=j.id
    where j.state='reserved' and (j.expires_at<=now() or o.outcome_at<now()-interval '2 minutes')
      and (j.settlement_check_after is null or j.settlement_check_after<=now())
      and not exists(select from token_child_work c where c.job_id=j.id and c.finished_at is null)
    order by j.settlement_check_after nulls first,j.expires_at,j.id limit 100
  loop
    if token_finish(r.id)='reserved' then
      update token_jobs set settlement_check_after=least(now()+interval '1 minute',expires_at) where id=r.id;
    end if;
  end loop;
end $$;

create or replace function public.create_dispatch_admit(p_ingest uuid, p_trace uuid, p_collection uuid,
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
    -- Match settlement's wallet-before-job lock order on explicit retry.
    perform 1 from token_wallets where user_id=i.user_id for update;
    select state into wallet_state from token_jobs where id=p_ingest and mode='enforce' for update;
    if p_retry and i.status='failed' and wallet_state='reserved' then
      wallet_state:=token_finish(p_ingest);
      if wallet_state='reserved' then
        update ingest_requests set status='failed',updated_at=now() where id=p_ingest;
        return null;
      end if;
    end if;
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

-- A shared cursor bounds ledger reconciliation across worker replicas.
create table public.token_health_cursor (
  singleton boolean primary key check(singleton), last_owner uuid, next_check timestamptz not null
);
alter table public.token_health_cursor enable row level security;
revoke all on public.token_health_cursor from public,anon,authenticated;
insert into public.token_health_cursor values(true,null,'-infinity');
create index finops_unattributed_admission on public.finops_operations(admitted_at)
  where action='unattributed' and parent_id is null;

create function public.token_check_health() returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare cursor_owner uuid; owners uuid[]; drift integer; overdue bigint; unattributed bigint;
begin
  select last_owner into cursor_owner from token_health_cursor
    where singleton and next_check<=now() for update skip locked;
  if not found then return null; end if;
  select array_agg(user_id order by user_id) into owners from (
    select user_id from token_wallets where cursor_owner is null or user_id>cursor_owner
    order by user_id limit 25
  ) batch;
  select count(*) into drift from token_wallets w
    cross join lateral (select coalesce(sum(daily_delta),0) d,coalesce(sum(extra_delta),0) e
                        from token_entries where user_id=w.user_id) ledger
    where w.user_id=any(owners) and (w.daily<>ledger.d or w.extra<>ledger.e);
  select count(*) into overdue from token_jobs where state='reserved' and expires_at<now()-interval '5 minutes';
  select count(*) into unattributed from finops_operations o where o.action='unattributed'
    and o.parent_id is null and admitted_at>=now()-interval '10 minutes'
    and exists(select from finops_events e where e.operation_id=o.id and e.provider<>'local');
  update token_health_cursor set next_check=now()+interval '5 minutes',
    last_owner=case when cardinality(owners)=25 then owners[25] end where singleton;
  return jsonb_build_object('overdue',overdue,'unattributed',unattributed,'walletDrift',drift);
end $$;
revoke all on function public.token_check_health() from public,anon,authenticated;
grant execute on function public.token_check_health() to service_role;
commit;
