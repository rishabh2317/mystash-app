begin;

create table public.profile_blocks (
  blocker uuid not null references public.users(id) on delete cascade,
  target uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, target),
  check (blocker <> target)
);
create index profile_blocks_target on public.profile_blocks(target, blocker);

create table public.profile_reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid not null references public.users(id) on delete cascade,
  target uuid not null references public.users(id) on delete cascade,
  reason text not null check (reason in ('spam','impersonation','harassment','unsafe','other')),
  status text not null default 'open' check (status in ('open','reviewed','dismissed')),
  created_at timestamptz not null default now(),
  check (reporter <> target)
);
create unique index profile_reports_open_reason on public.profile_reports(reporter,target,reason) where status = 'open';
create index profile_reports_review_queue on public.profile_reports(created_at) where status = 'open';

alter table public.profile_blocks enable row level security;
alter table public.profile_reports enable row level security;
revoke all on public.profile_blocks, public.profile_reports from public, anon, authenticated;
grant all on public.profile_blocks, public.profile_reports to service_role;

create function public.report_profile(p_target uuid, p_reason text) returns void
language sql security definer set search_path = '' as $$
  insert into public.profile_reports(reporter,target,reason) values(auth.uid(),p_target,p_reason)
  on conflict (reporter,target,reason) where status = 'open' do nothing;
$$;

create function public.set_profile_block(p_target uuid, p_blocked boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); member uuid; edge record;
begin
  if actor is null or p_target is null or p_target = actor or p_blocked is null then
    raise exception 'Invalid block request' using errcode='22023';
  end if;
  -- Same ordered user locks as engagement_commit. A concurrent follow must
  -- either precede this transaction or observe the committed block.
  for member in select u from unnest(array[actor,p_target]) u order by u loop
    perform pg_advisory_xact_lock(hashtextextended('engagement:user:' || member,0));
  end loop;
  if p_blocked then
    insert into public.profile_blocks(blocker,target) values(actor,p_target) on conflict do nothing;
    for edge in select user_id,object_id from public.engagement_relationship_edges
      where edge_type='FOLLOW' and object_type='creator' and state='ACTIVE' and
        ((user_id=actor and object_id=p_target::text) or (user_id=p_target and object_id=actor::text))
    loop
      perform public.engagement_commit_v1(jsonb_build_object('event_id',gen_random_uuid(),
        'interaction_type','unfollow','object_type','creator','object_id',edge.object_id,'actor_user_id',edge.user_id));
    end loop;
  else
    delete from public.profile_blocks where blocker=actor and target=p_target;
  end if;
end;
$$;

create function public.guard_blocked_follow() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select from public.profile_blocks
      where (blocker=new.user_id and target=new.object_id::uuid)
         or (target=new.user_id and blocker=new.object_id::uuid)) then
    raise exception 'Follow unavailable' using errcode='42501';
  end if;
  return new;
end;
$$;
create trigger guard_blocked_follow before insert or update on public.engagement_relationship_edges
for each row when (new.edge_type='FOLLOW' and new.object_type='creator' and new.state='ACTIVE')
execute function public.guard_blocked_follow();

revoke all on function public.report_profile(uuid,text), public.set_profile_block(uuid,boolean), public.guard_blocked_follow() from public,anon,authenticated;
grant execute on function public.report_profile(uuid,text), public.set_profile_block(uuid,boolean) to authenticated;

create function public.hidden_creator_ids(p_viewer uuid) returns uuid[]
language sql stable security definer set search_path='' as $$
  select array(select target from public.profile_blocks where blocker=p_viewer
               union select blocker from public.profile_blocks where target=p_viewer);
$$;
revoke all on function public.hidden_creator_ids(uuid) from public,anon,authenticated;
grant execute on function public.hidden_creator_ids(uuid) to service_role;

create function public.can_view_creator(p_creator uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select not exists(select from public.profile_blocks
    where (blocker=auth.uid() and target=p_creator) or (target=auth.uid() and blocker=p_creator));
$$;
revoke all on function public.can_view_creator(uuid) from public,anon;
grant execute on function public.can_view_creator(uuid) to authenticated;
-- The Watch videos policy already checks visibility of the backing collection.
create policy collections_visible_creator on public.collections as restrictive
  for select to authenticated using (public.can_view_creator(creator_id));

create function public.my_blocked_accounts(p_after uuid) returns table(id uuid, username text)
language sql stable security definer set search_path='' as $$
  select u.id,u.username from public.profile_blocks b join public.users u on u.id=b.target
    where b.blocker=auth.uid() and (p_after is null or b.target>p_after) and u.deleted_at is null
    order by b.target limit 100;
$$;
revoke all on function public.my_blocked_accounts(uuid) from public,anon;
grant execute on function public.my_blocked_accounts(uuid) to authenticated;
commit;
