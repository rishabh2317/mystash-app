begin;
create index if not exists source_preview_ties on public.user_place_save_sources(user_id,user_import_id,content_source_place_id,save_id);
create index if not exists source_preview_primary on public.user_place_saves(user_id,user_import_id,content_source_place_id) where removed_at is null;
create function public.find_source_preview_save_ids(p_user uuid,p_import uuid,p_results uuid[])
returns uuid[] language sql stable security definer set search_path=pg_catalog,public as $$
 with owned as (
  select id from user_imports where user_id=p_user and id=p_import and hidden_at is null and cardinality(p_results)<=50
 ), ids as (
  select s.id from owned o join user_place_saves s on s.user_import_id=o.id and s.user_id=p_user
   where s.removed_at is null and s.content_source_place_id=any(p_results)
  union
  select s.id from owned o join user_place_save_sources a on a.user_import_id=o.id and a.user_id=p_user
   join user_place_saves s on s.id=a.save_id and s.user_id=p_user and s.removed_at is null
   where a.content_source_place_id=any(p_results)
 )
 select coalesce(array_agg(id),'{}'::uuid[]) from ids
$$;
revoke all on function public.find_source_preview_save_ids(uuid,uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.find_source_preview_save_ids(uuid,uuid,uuid[]) to service_role;
commit;
