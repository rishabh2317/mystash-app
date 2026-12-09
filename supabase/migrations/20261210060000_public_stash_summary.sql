begin;
create function public.public_stash_summary(p_public uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare owner uuid;counts jsonb;
begin
 owner:=public_stash_visible_owner(p_public,null);
 if owner is null then raise exception 'Stash unavailable' using errcode='P0002';end if;
 SELECT jsonb_build_object('products',(SELECT count(*) FROM cart_items c LEFT JOIN catalog_products p ON p.id=c.catalog_product_id LEFT JOIN discovered_products d ON d.id=c.discovered_product_id
 WHERE c.user_id=owner AND c.removed_at IS NULL AND c.published_at IS NOT NULL AND(p.status='ACTIVE' OR d.internal_status='ACTIVE')),
 'places',(SELECT count(*) FROM user_place_saves s JOIN places p ON p.id=s.place_id WHERE s.user_id=owner AND s.removed_at IS NULL AND s.published_at IS NOT NULL AND (s.save_origin='direct' OR EXISTS(SELECT 1 FROM content_source_places h WHERE h.id=s.content_source_place_id AND h.retired_at IS NULL)))) into counts;
 return jsonb_build_object('username',(select username from users where id=owner),'counts',counts);
end $$;
revoke all on function public.public_stash_summary(uuid) from public,anon,authenticated;
grant execute on function public.public_stash_summary(uuid) to service_role;
commit;
