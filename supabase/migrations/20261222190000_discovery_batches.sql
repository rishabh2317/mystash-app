-- The API supplies the authenticated viewer. Neither RPC is callable by clients.
create or replace function public.discovery_creators(
  p_viewer uuid, p_exclude uuid, p_before timestamptz, p_after_id uuid, p_limit int, p_previews boolean
) returns jsonb language sql stable security invoker set search_path = '' as $$
with latest as (
  -- Apply the cursor AFTER grouping. An older post cannot reintroduce its creator.
  select c.creator_id, max(v.created_at) as last_post
  from public.videos v join public.collections c on c.id=v.collection_id
  where c.deleted_at is null and c.status='published' and c.visibility='public'
    and c.moderation_state='clear' and v.created_at is not null
    and c.creator_id is distinct from p_viewer and c.creator_id is distinct from p_exclude
    and c.creator_id <> all(public.hidden_creator_ids(p_viewer))
  group by c.creator_id
), candidates as materialized (
  select u.id, u.username, u.display_name, u.profile_photo_url, u.followers_count, l.last_post
  from latest l join public.user_public_profiles u on u.id=l.creator_id
  where u.username is not null and (p_before is null or (l.last_post,u.id)<(p_before,p_after_id))
  order by l.last_post desc,u.id desc limit least(15,greatest(1,p_limit))+1
), page as (
  select * from candidates order by last_post desc,id desc limit least(15,greatest(1,p_limit))
)
select jsonb_build_object('items',coalesce(jsonb_agg(jsonb_build_object(
  'creator',jsonb_build_object('userId',p.id,'username',p.username,'displayName',p.display_name,
    'avatarUrl',p.profile_photo_url,'followersCount',coalesce(p.followers_count,0),
    'isFollowing',exists(select 1 from public.engagement_relationship_edges e
      where e.user_id=p_viewer and e.object_type='creator' and e.object_id=p.id::text
        and e.edge_type='FOLLOW' and e.state='ACTIVE')),
  'previewUrls',case when p_previews then array(
    select c.hero_thumbnail_url from public.collections c where c.creator_id=p.id
    and c.status='published' and c.visibility='public' and c.moderation_state='clear'
    and c.deleted_at is null and c.published_at is not null and nullif(trim(c.hero_thumbnail_url),'') is not null
    order by c.published_at desc,c.id desc limit 3) else array[]::text[] end
) order by p.last_post desc,p.id desc),'[]'::jsonb),
'next',case when (select count(*) from candidates)>p_limit then
  (select jsonb_build_object('at',last_post,'id',id) from page order by last_post,id limit 1) end)
from page p;
$$;

create or replace function public.discovery_summaries(p_viewer uuid,p_ids uuid[],p_shelves uuid[])
returns jsonb language sql stable security invoker set search_path = '' as $$
with visible as materialized (
  select c.id,c.slug,c.title,c.hero_thumbnail_url,c.published_at,c.creator_id,c.views_count,c.saves_count,
    u.username,u.display_name,u.profile_photo_url,u.followers_count
  from public.collections c join public.user_public_profiles u on u.id=c.creator_id
  where c.id=any(p_ids||p_shelves) and c.deleted_at is null and c.status='published'
    and c.visibility='public' and c.moderation_state='clear'
    and c.creator_id <> all(public.hidden_creator_ids(p_viewer))
), authors as (select distinct on (creator_id) * from visible where id=any(p_shelves) order by creator_id,id)
select jsonb_build_object('collections',array(
  select jsonb_build_object('id',v.id,'slug',v.slug,'title',v.title,'publishedAt',v.published_at,
    'heroThumbnailUrl',coalesce(nullif(trim(v.hero_thumbnail_url),''),(select m.thumbnail_url
      from public.collection_media m where m.collection_id=v.id and m.is_primary limit 1)),
    'productTagCount',(select count(*) from public.collection_product_tags t
      where t.collection_id=v.id and t.deleted_at is null and t.include_in_publish and t.visibility='visible'),
    'creator',jsonb_build_object('id',v.creator_id,'username',v.username,'displayName',v.display_name,'avatarUrl',v.profile_photo_url),
    'counters',jsonb_build_object('views',v.views_count,'saves',v.saves_count))
  from visible v where v.id=any(p_ids) order by array_position(p_ids,v.id)
),'shelves',array(
  select jsonb_build_object('collectionId',a.id,'username',a.username,'title',coalesce(a.display_name,a.username),
    'avatarUrl',a.profile_photo_url,'followers',coalesce(a.followers_count,0),
    'productCount',count(*),'previewUrls',(array_agg(products.image_snapshot order by products.catalog_product_id))[1:8])
  from authors a cross join lateral (
    select distinct on (t.catalog_product_id) t.catalog_product_id,t.image_snapshot
    from public.collections c join public.collection_product_tags t on t.collection_id=c.id
    where c.creator_id=a.creator_id and c.deleted_at is null and c.status='published'
      and c.visibility='public' and c.moderation_state='clear' and t.deleted_at is null
      and t.visibility='visible' and t.include_in_publish is not false and t.catalog_product_id is not null
    order by t.catalog_product_id,t.image_snapshot nulls last
  ) products group by a.id,a.username,a.display_name,a.profile_photo_url,a.followers_count
));
$$;
revoke all on function public.discovery_creators(uuid,uuid,timestamptz,uuid,int,boolean),
  public.discovery_summaries(uuid,uuid[],uuid[]) from public,anon,authenticated;
grant execute on function public.discovery_creators(uuid,uuid,timestamptz,uuid,int,boolean),
  public.discovery_summaries(uuid,uuid[],uuid[]) to service_role;
