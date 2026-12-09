BEGIN;
-- This predicate only answers for the caller. A newly authenticated user
-- can still complete onboarding before their public profile exists.
CREATE FUNCTION public.mystash_session_allowed() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS (SELECT FROM auth.users WHERE id=auth.uid())
   AND NOT EXISTS (SELECT FROM public.users WHERE id=auth.uid()
     AND (deleted_at IS NOT NULL OR account_status='DELETED'))
$$;
REVOKE ALL ON FUNCTION public.mystash_session_allowed() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mystash_session_allowed() TO authenticated, service_role;
-- Restrict direct owner reads/writes as well as authenticated API routes.
DO $$ DECLARE relation text; BEGIN
 FOREACH relation IN ARRAY ARRAY['users','cart_items','user_imports','ingest_requests',
    'collections','collection_media','collection_product_tags','public_stashes',
    'user_place_saves','user_place_save_sources','private_product_findings'] LOOP
   EXECUTE format('CREATE POLICY mystash_session_allowed ON public.%I AS RESTRICTIVE
     FOR ALL TO authenticated USING ((SELECT public.mystash_session_allowed()))
     WITH CHECK ((SELECT public.mystash_session_allowed()))',relation);
 END LOOP;
END $$;
CREATE POLICY active_avatar_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK (bucket_id <> 'profile-photos' OR (SELECT public.mystash_session_allowed()));
CREATE POLICY active_avatar_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING (bucket_id <> 'profile-photos' OR (SELECT public.mystash_session_allowed()))
 WITH CHECK (bucket_id <> 'profile-photos' OR (SELECT public.mystash_session_allowed()));
CREATE POLICY active_avatar_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
 USING (bucket_id <> 'profile-photos' OR (SELECT public.mystash_session_allowed()));
create or replace function public.report_profile(p_target uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.mystash_session_allowed() then raise insufficient_privilege; end if;
  insert into public.profile_reports(reporter,target,reason) values(auth.uid(),p_target,p_reason)
  on conflict (reporter,target,reason) where status = 'open' do nothing;
end $$;
create or replace function public.set_profile_block(p_target uuid, p_blocked boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); member uuid; edge record;
begin
  if not public.mystash_session_allowed() then raise insufficient_privilege; end if;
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
create or replace function public.can_view_creator(p_creator uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select public.mystash_session_allowed() and not exists(select from public.profile_blocks
    where (blocker=auth.uid() and target=p_creator) or (target=auth.uid() and blocker=p_creator));
$$;
create or replace function public.my_blocked_accounts(p_after uuid) returns table(id uuid, username text)
language sql stable security definer set search_path='' as $$
  select u.id,u.username from public.profile_blocks b join public.users u on u.id=b.target
    where public.mystash_session_allowed() and b.blocker=auth.uid() and (p_after is null or b.target>p_after) and u.deleted_at is null
    order by b.target limit 100;
$$;
COMMIT;
