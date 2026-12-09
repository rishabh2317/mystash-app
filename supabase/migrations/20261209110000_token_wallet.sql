begin;
-- Policy rows are immutable through the application. Accounts explicitly opt into a version.
create table public.token_policies (
  version bigint generated always as identity primary key,
  allowance bigint not null check(allowance between 1 and 1000000000),
  allowance_usd_micros bigint not null check(allowance_usd_micros between 1 and 1000000000),
  refill_seconds integer not null check(refill_seconds between 60 and 31536000),
  find_quote bigint not null check(find_quote between 1 and 1000000000),
  create_quote bigint not null check(create_quote between 1 and 1000000000),
  cache_fee bigint not null default 0 check(cache_fee between 0 and least(find_quote,create_quote)),
  charge_empty boolean not null default true, charge_partial boolean not null default true,
  actor uuid not null references auth.users, created_at timestamptz not null default now()
);
create table public.token_wallets (
  user_id uuid primary key references auth.users on delete cascade,
  policy bigint not null references public.token_policies,
  mode text not null check(mode in ('shadow','enforce')),
  daily bigint not null check(daily>=0), extra bigint not null default 0 check(extra>=0),
  period_start timestamptz not null, next_refill timestamptz not null
);
create table public.token_jobs (
  id uuid primary key references public.finops_operations,
  user_id uuid not null references public.token_wallets,
  policy bigint not null references public.token_policies,
  mode text not null, quote bigint not null, period_start timestamptz not null,
  daily_hold bigint not null default 0, extra_hold bigint not null default 0,
  state text not null check(state in ('held','reserved','settled','released')),
  charged bigint not null default 0 check(charged between 0 and quote),
  receipt_after timestamptz not null default '-infinity',
  expires_at timestamptz not null, finished_at timestamptz
);
create index token_pending_jobs on public.token_jobs(expires_at) where state='reserved';
create table public.token_entries (
  id bigint generated always as identity primary key,user_id uuid not null references public.token_wallets,
  operation_id uuid references public.token_jobs, actor uuid references auth.users,reason text not null,
  daily_delta bigint not null default 0,extra_delta bigint not null default 0,
  request_id uuid unique, note text,created_at timestamptz not null default now()
);
create index token_history_by_owner on public.token_entries(user_id,id);

create function public.token_refresh(p_user uuid) returns public.token_wallets
language plpgsql set search_path=pg_catalog,public as $$
declare w token_wallets; p token_policies; span interval;
begin
 select * into strict w from token_wallets where user_id=p_user for update;
 if now()>=w.next_refill then
   select * into strict p from token_policies where version=w.policy;
   span=make_interval(secs=>p.refill_seconds);
   w.period_start=date_bin(span,now(),w.next_refill);
   insert into token_entries(user_id,reason,daily_delta) values(p_user,'periodic_refill',p.allowance-w.daily);
   update token_wallets set daily=p.allowance,period_start=w.period_start,next_refill=w.period_start+span
     where user_id=p_user returning * into w;
 end if;
 return w;
end $$;

create function public.token_enroll(p_user uuid,p_policy bigint,p_mode text,p_actor uuid) returns void
language plpgsql set search_path=pg_catalog,public as $$
declare p token_policies;
begin
 select * into strict p from token_policies where version=p_policy;
 insert into token_wallets(user_id,policy,mode,daily,period_start,next_refill)
 values(p_user,p_policy,p_mode,p.allowance,now(),now()+make_interval(secs=>p.refill_seconds))
 on conflict do nothing;
 if found then
   insert into token_entries(user_id,actor,reason,daily_delta,note) values(p_user,p_actor,'initial_allowance',p.allowance,p_mode||':'||p_policy);
 else
   perform token_refresh(p_user);
   if exists(select 1 from token_wallets where user_id=p_user and mode<>p_mode) then
     if p_mode<>'enforce' or exists(select 1 from token_jobs where user_id=p_user and state='reserved') then
       raise exception 'wallet transition requires drained shadow jobs';
     end if;
     -- Start the real wallet afresh; carry all real admin grants across the simulation.
     insert into token_entries(user_id,actor,reason,daily_delta,extra_delta,note)
       select p_user,p_actor,'pilot_activation',p.allowance-daily,
         coalesce((select sum(extra_delta) from token_entries where user_id=p_user and reason='admin_topup'),0)-extra,p_policy::text
       from token_wallets where user_id=p_user;
     update token_wallets set policy=p_policy,mode=p_mode,daily=p.allowance,
       extra=coalesce((select sum(extra_delta) from token_entries where user_id=p_user and reason='admin_topup'),0),
       period_start=now(),next_refill=now()+make_interval(secs=>p.refill_seconds) where user_id=p_user;
     return;
   end if;
   update token_wallets set policy=p_policy where user_id=p_user and policy<>p_policy;
   if found then insert into token_entries(user_id,actor,reason,note) values(p_user,p_actor,'policy_changed',p_policy::text); end if;
 end if;
end $$;

create function public.token_topup(p_user uuid,p_amount bigint,p_request uuid,p_actor uuid,p_reason text)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare prev token_entries;
begin
 if p_request is null or p_actor is null or p_amount is null or p_amount not between 1 and 1000000000 or
   nullif(trim(p_reason),'') is null or length(p_reason)>500 then raise exception 'invalid topup';end if;
 perform token_refresh(p_user);
 insert into token_entries(user_id,actor,request_id,reason,extra_delta,note)
 values(p_user,p_actor,p_request,'admin_topup',p_amount,p_reason) on conflict(request_id) do nothing;
 if not found then
   select * into strict prev from token_entries where request_id=p_request;
   if (prev.user_id,prev.extra_delta,prev.actor,prev.note) is distinct from (p_user,p_amount,p_actor,p_reason)
     then raise exception 'topup replay conflict';end if;
   return;
 end if;
 update token_wallets set extra=extra+p_amount where user_id=p_user;
end $$;

create function public.token_reserve(p_op uuid,p_retry boolean default false) returns text
language plpgsql set search_path=pg_catalog,public as $$
declare o finops_operations; w token_wallets; p token_policies; j token_jobs; d bigint;
begin
 select * into strict o from finops_operations where id=p_op;
 if o.kind not in ('create','find') or not exists(select 1 from token_wallets where user_id=o.user_id) then return 'off';end if;
 w=token_refresh(o.user_id);
 select * into strict p from token_policies where version=w.policy;
 insert into token_jobs(id,user_id,policy,mode,quote,period_start,state,expires_at)
 values(o.id,w.user_id,p.version,w.mode,case when o.kind='find' then p.find_quote else p.create_quote end,w.period_start,'held',now()+interval '1 hour')
 on conflict do nothing;
 if not found and not p_retry then return (select state from token_jobs where id=p_op);end if;
 select * into strict j from token_jobs where id=p_op for update;
 if p_retry and j.state='released' and j.charged=0 and (o.outcome='failed' or o.outcome_at is null) then
   update token_jobs set state='held',daily_hold=0,extra_hold=0,finished_at=null,receipt_after=clock_timestamp()
    where id=p_op returning * into j;
   update finops_operations set outcome=null,outcome_at=null where id=p_op;
 end if;
 if j.state<>'held' or w.daily+w.extra<j.quote then return j.state;end if;
 if p_retry and o.kind='find' and j.mode='enforce' then
   -- Receipt-based shares already have an outbox row. Older /imports clients do not.
   update share_acceptance_receipts set dispatch_pending=true,dispatch_after=now() where import_id=o.id and user_id=w.user_id;
   if not found then
     insert into share_acceptance_receipts(user_id,capture_id,import_id,payload_digest,reply)
       values(w.user_id,gen_random_uuid(),o.id,encode(sha256(uuid_send(o.id)),'hex'),jsonb_build_object('created',false,'importId',o.id));
   end if;
 end if;
 d=least(j.quote,w.daily);
 update token_wallets set daily=daily-d,extra=extra-(j.quote-d) where user_id=w.user_id;
 update token_jobs set state='reserved',period_start=w.period_start,daily_hold=d,extra_hold=j.quote-d,
  expires_at=now()+interval '1 hour' where id=p_op;
 insert into token_entries(user_id,operation_id,reason,daily_delta,extra_delta)
 values(w.user_id,p_op,'reservation',-d,d-j.quote);
 return 'reserved';
end $$;

create function public.token_admit_operation() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if new.user_id is not null and (new.kind='create' and new.action in ('automatic','manual','resolve','append','publish','publish_collection') or (new.kind='find' and new.action='extract')) then perform token_reserve(new.id);end if;
 return new;
end $$;
create trigger token_admission after insert on public.finops_operations for each row execute function public.token_admit_operation();

-- Resolve background child ownership without crossing presentation or a separately quoted job.
create function public.token_job_for(p_op uuid) returns uuid language sql stable set search_path=pg_catalog,public as $$
 with recursive ancestry as (
  select id,parent_id,kind,array[id] path from finops_operations where id=p_op
  union all select p.id,p.parent_id,p.kind,a.path||p.id from ancestry a join finops_operations p on p.id=a.parent_id
   where a.kind<>'presentation' and not p.id=any(a.path)
 ) select a.id from ancestry a join token_jobs j using(id) where a.kind<>'presentation' order by cardinality(path) limit 1
$$;
create function public.token_guard_dispatch() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare j token_jobs;
begin
 if new.provider='local' then return new;end if;
 select * into j from token_jobs where id=token_job_for(new.operation_id) for update;
 if found and j.mode='enforce' and (j.state<>'reserved' or j.expires_at<=now()) then raise exception 'token_dispatch_held';end if;
 return new;
end $$;
create trigger token_provider_gate before insert on public.finops_events for each row execute function public.token_guard_dispatch();

create function public.token_finish(p_op uuid) returns text language plpgsql set search_path=pg_catalog,public as $$
declare j token_jobs; w token_wallets; p token_policies; o finops_operations;
 known numeric; pending boolean; n bigint; cost bigint=0; dr bigint; er bigint; reuse boolean;
begin
 select * into strict j from token_jobs where id=p_op;
 w=token_refresh(j.user_id);
 select * into strict j from token_jobs where id=p_op for update;
 if j.state<>'reserved' then return j.state;end if;
 select * into strict o from finops_operations where id=p_op;
 select * into strict p from token_policies where version=j.policy;
 with recursive tree as (
  select p_op id union select c.id from tree t join finops_operations c on c.parent_id=t.id
   where c.kind<>'presentation' and not exists(select 1 from token_jobs own where own.id=c.id)
 )
 select coalesce(sum(e.gross_usd) filter(where e.provider<>'local' and e.complete),0),
  count(*) filter(where e.provider<>'local'), coalesce(bool_or(e.state='pending'),false),
  coalesce(bool_or(e.provider='local' and e.stage='source_reuse' and e.counters->>'ready'='1'),false)
 into known,n,pending,reuse from tree join finops_attempt_costs e on e.operation_id=tree.id and e.started_at>=j.receipt_after;
 if o.outcome_at is null or pending then
   if j.expires_at>now() then return 'reserved';end if;
 elsif o.outcome in ('found','ready_for_review','published','review_required','completed') or
   (o.outcome='partial' and p.charge_partial) or (o.outcome='empty' and p.charge_empty) then
   cost=least(j.quote,case when n=0 and reuse then p.cache_fee else ceil(known*1000000*p.allowance/p.allowance_usd_micros) end);
 end if;
 dr=case when j.period_start=w.period_start then greatest(j.daily_hold-cost,0) else 0 end;
 er=j.extra_hold-greatest(cost-j.daily_hold,0);
 update token_wallets set daily=daily+dr,extra=extra+er where user_id=w.user_id;
 update token_jobs set state=case when cost>0 then 'settled' else 'released' end,charged=cost,finished_at=now() where id=p_op returning * into j;
 insert into token_entries(user_id,operation_id,reason,daily_delta,extra_delta,note)
 values(w.user_id,p_op,j.state,dr,er,'charged='||cost);
 return j.state;
end $$;

create function public.token_sweep() returns void language plpgsql set search_path=pg_catalog,public as $$
declare row record;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('mystash-token-sweep',0)) then return;end if;
 for row in select user_id from token_wallets where next_refill<=now() order by user_id limit 100 loop
   perform token_refresh(row.user_id);
 end loop;
 for row in select j.id from token_jobs j join finops_operations o on o.id=j.id
   where j.state='reserved' and (j.expires_at<=now() or o.outcome_at<now()-interval '2 minutes')
   order by (j.expires_at<=now()) desc,j.expires_at,j.user_id limit 100 loop perform token_finish(row.id); end loop;
end $$;

CREATE OR REPLACE FUNCTION public.share_claim_dispatch(p_lease uuid, p_limit integer DEFAULT 25)
RETURNS TABLE(user_id uuid,capture_id uuid,import_id uuid) LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH candidates AS (
    SELECT r.user_id,r.capture_id FROM share_acceptance_receipts r
    JOIN user_imports u ON u.id=r.import_id JOIN content_sources c ON c.id=u.content_source_id
    WHERE not exists(select 1 from public.token_jobs j where j.id=r.import_id and j.mode='enforce' and j.state='held')
      AND r.dispatch_after <= now() AND u.hidden_at IS NULL
      AND (r.dispatch_pending OR c.processing_status='QUEUED')
    ORDER BY r.dispatch_after,r.user_id,r.capture_id
    LIMIT greatest(1,least(p_limit,50)) FOR UPDATE OF r SKIP LOCKED
  )
  UPDATE share_acceptance_receipts r SET dispatch_lease=p_lease,dispatch_after=now()+interval '60 seconds'
  FROM candidates c WHERE r.user_id=c.user_id AND r.capture_id=c.capture_id
  RETURNING r.user_id,r.capture_id,r.import_id;
$$;

CREATE OR REPLACE FUNCTION public.find_claim_image_dispatch(p_lease uuid,p_limit integer DEFAULT 25)
RETURNS TABLE(user_id uuid,capture_id uuid,import_id uuid) LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH picked AS (SELECT r.user_id,r.capture_id FROM share_acceptance_receipts r JOIN user_imports i ON i.id=r.import_id
  JOIN content_sources s ON s.id=i.content_source_id WHERE i.hidden_at IS NULL AND s.media_kind='IMAGE' AND not exists(select 1 from public.token_jobs j where j.id=r.import_id and j.mode='enforce' and j.state='held') AND r.dispatch_after<=clock_timestamp()
  AND (r.dispatch_pending OR s.processing_status='QUEUED') ORDER BY r.dispatch_after LIMIT greatest(1,least(p_limit,25)) FOR UPDATE OF r SKIP LOCKED)
 UPDATE share_acceptance_receipts r SET dispatch_lease=p_lease,dispatch_after=clock_timestamp()+interval '60 seconds'
 FROM picked p WHERE r.user_id=p.user_id AND r.capture_id=p.capture_id RETURNING r.user_id,r.capture_id,r.import_id
$$;

do $$ declare t text; f regprocedure;
begin
 foreach t in array array['token_policies','token_wallets','token_jobs','token_entries'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
  execute format('grant select on public.%I to service_role',t);
 end loop;
 grant insert on public.token_policies to service_role;
 for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in
 ('token_refresh','token_enroll','token_topup','token_reserve','token_admit_operation','token_job_for','token_guard_dispatch','token_finish','token_sweep') loop
  execute format('alter function %s security definer',f);
  execute format('revoke all on function %s from public,anon,authenticated',f);
  execute format('grant execute on function %s to service_role',f);
 end loop;
end $$;
commit;
