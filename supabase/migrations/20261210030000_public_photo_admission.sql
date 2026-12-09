begin;
create table public.public_photo_admissions(client_hash text not null, admitted_at timestamptz not null);
alter table public.public_photo_admissions enable row level security;
revoke all on public.public_photo_admissions from public,anon,authenticated,service_role;

-- At most 60 short-lived records. All API replicas reserve before a paid call.
create function public.public_photo_admit(p_client_hash text) returns boolean
language plpgsql security definer set search_path=pg_catalog,public as $$
declare moment timestamptz;
begin
 if p_client_hash is null or p_client_hash !~ '^[0-9a-f]{64}$' then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended('mystash-public-photo',0));
 moment:=clock_timestamp();
 delete from public_photo_admissions where admitted_at<=moment-interval '1 minute';
 if (select count(*)>=60 or count(*) filter(where client_hash=p_client_hash)>=6 from public_photo_admissions)
 then return false; end if;
 insert into public_photo_admissions values(p_client_hash,moment);
 return true;
end $$;
revoke all on function public.public_photo_admit(text) from public,anon,authenticated;
grant execute on function public.public_photo_admit(text) to service_role;
commit;
