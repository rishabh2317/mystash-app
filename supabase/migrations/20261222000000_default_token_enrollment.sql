begin;

-- Pin the rollout to policy 1. Creating an experimental policy must never
-- silently change the terms for subsequent signups.
create or replace function public.mystash_enroll_new_wallet()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if new.deleted_at is null and exists (select 1 from public.token_policies where version = 1) then
    perform public.token_enroll(new.id, 1, 'enforce', null);
  end if;
  return new;
end $$;
revoke all on function public.mystash_enroll_new_wallet() from public, anon, authenticated;

drop trigger if exists mystash_default_wallet on auth.users;
create trigger mystash_default_wallet after insert on auth.users
  for each row execute function public.mystash_enroll_new_wallet();

-- Installing the trigger first closes the race with signups during backfill.
-- Skip existing enforced wallets entirely, including any custom policies.
do $$
declare account uuid;
begin
  if not exists (select 1 from public.token_policies where version = 1) then return; end if;
  for account in
    select a.id from auth.users a
    where a.deleted_at is null
      and not exists (select 1 from public.account_deletion_requests d where d.user_id = a.id)
      and not exists (select 1 from public.users u where u.id = a.id
        and (u.deleted_at is not null or u.account_status = 'DELETED'))
      and not exists (select 1 from public.token_wallets w where w.user_id = a.id and w.mode = 'enforce')
    order by a.id
  loop
    perform public.token_enroll(account, 1, 'enforce', null);
  end loop;
end $$;
commit;
