-- Explicit catalog saves use the existing membership writer and its per-user lock.
-- No changes to automatic import, removal or Find functions.
create function public.stash_catalog_put(p_user uuid, p_catalog uuid, p_source jsonb)
returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare
  cid uuid := (p_source->>'source_collection_id')::uuid;
  tag uuid := (p_source->>'source_collection_product_tag_id')::uuid;
  owner_id uuid;
  studio boolean;
  prior cart_items%rowtype;
  saved cart_items%rowtype;
  result jsonb;
begin
  if cid is not null then
    select creator_id, origin_platform='collection' into owner_id,studio
    from collections where id=cid and deleted_at is null and status='published'
      and visibility in ('public','unlisted') and moderation_state='clear';
    if not found then raise exception 'Collection unavailable' using errcode='23514'; end if;
  end if;
  if studio then
    -- Old clients may omit a tag only when the stored destination is unique.
    select d.tag_id into strict tag from creator_product_destination(cid,p_catalog,tag) d
      where d.destination is not null;
  elsif tag is not null then
    raise exception 'Invalid creator tag' using errcode='23514';
  end if;
  p_source := p_source || jsonb_build_object('source_creator_id',owner_id,
    'source_collection_product_tag_id',tag);
  -- Match the lock order used by find_cart_put. An active save keeps its original source.
  perform id from catalog_products where id=p_catalog for share;
  perform pg_advisory_xact_lock(hashtextextended('find-cart:'||p_user::text,0));
  select * into prior from cart_items where user_id=p_user and catalog_product_id=p_catalog for update;
  result := find_cart_put(p_user,p_catalog,null,p_source,false);
  if prior.removed_at is not null and (prior.source_collection_id is not null or cid is not null) then
    update cart_items set source_collection_id=cid, source_creator_id=owner_id,
      source_collection_product_tag_id=tag, source_surface=p_source->>'source_surface',
      source_content_source_id=null, source_user_import_id=null
      where id=prior.id returning * into saved;
    result := jsonb_set(result,'{item}',to_jsonb(saved));
  end if;
  return result;
exception when no_data_found or too_many_rows then
  raise exception 'Creator link unavailable or ambiguous' using errcode='23514';
end $$;
revoke all on function public.stash_catalog_put(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.stash_catalog_put(uuid,uuid,jsonb) to service_role;
