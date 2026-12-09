begin;
create table public.token_child_work (
 id uuid primary key, job_id uuid not null references public.token_jobs, queue_name text not null,
 queue_key text not null, checked_at timestamptz, created_at timestamptz not null default clock_timestamp(), finished_at timestamptz
);
create index token_child_open on public.token_child_work(job_id) where finished_at is null;
create table public.create_action_receipts (
 user_id uuid not null references auth.users on delete cascade, request_key text not null,
 payload_hash text not null, attempt uuid not null, created_at timestamptz not null default now(),
 status integer, response jsonb, primary key(user_id,request_key)
);
alter table public.token_child_work enable row level security;
alter table public.create_action_receipts enable row level security;
revoke all on public.token_child_work,public.create_action_receipts from public,anon,authenticated;
grant select,update on public.token_child_work,public.create_action_receipts to service_role;

create function public.token_open_child(p_id uuid,p_op uuid,p_queue text,p_key text) returns boolean
language plpgsql security definer set search_path=pg_catalog,public as $$
declare j token_jobs;
begin
 select * into j from token_jobs where id=token_job_for(p_op) for update;
 if not found then return false;end if;
 if j.state<>'reserved' then
   if j.mode='shadow' then return false;end if;
   raise exception 'token_work_closed';
 end if;
 insert into token_child_work(id,job_id,queue_name,queue_key) values(p_id,j.id,p_queue,p_key);
 return true;
end $$;
alter function public.token_finish(uuid) rename to token_finish_drained;
revoke execute on function public.token_finish_drained(uuid) from service_role;
create function public.token_finish(p_op uuid) returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare j token_jobs;
begin
 select * into strict j from token_jobs where id=p_op;
 perform token_refresh(j.user_id);
 select * into strict j from token_jobs where id=p_op for update;
 if exists(select from token_child_work where job_id=j.id and finished_at is null) then return j.state;end if;
 return token_finish_drained(p_op);
end $$;
create or replace function public.token_guard_dispatch() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare j token_jobs;
begin
 if new.provider='local' then return new;end if;
 select * into j from token_jobs where id=token_job_for(new.operation_id) for update;
 if found and j.mode='enforce' and (j.state<>'reserved' or (j.expires_at<=now() and
    not exists(select from token_child_work where job_id=j.id and finished_at is null))) then raise exception 'token_dispatch_held';end if;
 return new;
end $$;

create function public.create_action_claim(p_user uuid,p_key text,p_hash text,p_attempt uuid,p_legacy boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare r create_action_receipts;
begin
 insert into create_action_receipts(user_id,request_key,payload_hash,attempt) values(p_user,p_key,p_hash,p_attempt)
 on conflict do nothing;
 if found then return '{"state":"new"}';end if;
 select * into strict r from create_action_receipts where user_id=p_user and request_key=p_key for update;
 if r.payload_hash<>p_hash then return '{"state":"conflict"}';end if;
 if p_legacy and r.status between 200 and 499 and r.created_at < now()-interval '24 hours' then
    update create_action_receipts set attempt=p_attempt,status=null,response=null,created_at=now() where user_id=p_user and request_key=p_key;
    return '{"state":"new"}';
 end if;
 if r.status is null then return '{"state":"pending"}';end if;
 return jsonb_build_object('state','replay','status',r.status,'body',r.response);
end $$;
create function public.token_release_contract() returns integer language sql stable as $$select 2$$;
revoke all on function public.token_open_child(uuid,uuid,text,text),public.token_finish(uuid),public.create_action_claim(uuid,text,text,uuid,boolean),public.token_release_contract() from public,anon,authenticated;
grant execute on function public.token_open_child(uuid,uuid,text,text),public.token_finish(uuid),public.create_action_claim(uuid,text,text,uuid,boolean),public.token_release_contract() to service_role;
commit;
