begin;

-- Installation-wide opt-in. Configuration and counters are operator-owned.
create table public.fleet_provider_control (
  singleton boolean primary key check(singleton), enabled boolean not null default false
);
insert into public.fleet_provider_control values(true,false);
create table public.fleet_provider_limits (
  provider text primary key check(provider <> 'local'),
  max_active int not null check(max_active>0),
  daily_attempts int not null check(daily_attempts>0),
  daily_retries int not null check(daily_retries>=0),
  daily_budget_micros bigint not null check(daily_budget_micros>0),
  attempt_ceiling_micros bigint not null check(attempt_ceiling_micros>0),
  usage_day date, attempts int not null default 0, retries int not null default 0,
  committed_micros bigint not null default 0
);
alter table public.fleet_provider_control enable row level security;
alter table public.fleet_provider_limits enable row level security;
revoke all on public.fleet_provider_control,public.fleet_provider_limits from public,anon,authenticated,service_role;
create index finops_provider_pending on public.finops_events(provider) where state='pending' and provider<>'local';

create function public.fleet_limits_ready() returns boolean language sql stable security definer
set search_path=pg_catalog,public as $$
  select enabled and exists(select from fleet_provider_limits) from fleet_provider_control where singleton
$$;
revoke all on function public.fleet_limits_ready() from public,anon,authenticated;
grant execute on function public.fleet_limits_ready() to service_role;

create function public.fleet_provider_admit() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
declare lim fleet_provider_limits; today date;
  is_retry integer := (new.queue_retry>0 or new.provider_retry>0)::integer;
begin
  if new.provider='local' or not (select enabled from fleet_provider_control where singleton) then return new; end if;
  select * into lim from fleet_provider_limits where provider=new.provider for update;
  if not found then raise exception 'fleet_provider_unconfigured'; end if;
  today := (clock_timestamp() at time zone 'UTC')::date;
  if lim.usage_day is distinct from today then
    lim.attempts:=0; lim.retries:=0; lim.committed_micros:=0;
  end if;
  if lim.attempts>=lim.daily_attempts or lim.retries+is_retry>lim.daily_retries
     or lim.daily_budget_micros-lim.committed_micros<lim.attempt_ceiling_micros then
    raise exception 'fleet_provider_daily_limit';
  end if;
  if (select count(*) from (select 1 from finops_events where provider=new.provider and state='pending'
      limit lim.max_active) active)>=lim.max_active then raise exception 'fleet_provider_busy'; end if;
  update fleet_provider_limits set usage_day=today,attempts=lim.attempts+1,retries=lim.retries+is_retry,
    committed_micros=lim.committed_micros+lim.attempt_ceiling_micros where provider=new.provider;
  return new;
end $$;
revoke all on function public.fleet_provider_admit() from public,anon,authenticated;
create trigger fleet_provider_admit before insert on public.finops_events for each row execute function public.fleet_provider_admit();
commit;
