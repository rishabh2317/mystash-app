-- Same visibility gate, pagination and grants. Only the first display-name token is public.
CREATE OR REPLACE FUNCTION public.public_stash_window(p_public uuid,p_tab text,p_limit integer,p_time timestamptz,p_after uuid,p_preview uuid,p_counts boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE owner uuid;items jsonb;counts jsonb;curator jsonb;
BEGIN
 owner:=public_stash_visible_owner(p_public,p_preview);
 IF owner IS NULL THEN RAISE EXCEPTION 'Stash unavailable' USING ERRCODE='P0002';END IF;
 IF p_limit<1 OR p_limit>201 OR p_tab NOT IN('products','places') OR (p_time IS NULL)<>(p_after IS NULL) THEN RAISE EXCEPTION 'Invalid page' USING ERRCODE='22023';END IF;
 SELECT jsonb_build_object('username',username,'avatarUrl',profile_photo_url,
   'firstName',CASE WHEN display_name !~ '[@:/]' THEN substring(display_name FROM '[^[:space:]]+') END) INTO curator FROM users WHERE id=owner;
 IF p_counts THEN
 SELECT jsonb_build_object('products',(SELECT count(*) FROM cart_items c LEFT JOIN catalog_products p ON p.id=c.catalog_product_id LEFT JOIN discovered_products d ON d.id=c.discovered_product_id
 WHERE c.user_id=owner AND c.removed_at IS NULL AND c.published_at IS NOT NULL AND(p.status='ACTIVE' OR d.internal_status='ACTIVE')),
 'places',(SELECT count(*) FROM user_place_saves s JOIN places p ON p.id=s.place_id WHERE s.user_id=owner AND s.removed_at IS NULL AND s.published_at IS NOT NULL AND (s.save_origin='direct' OR EXISTS(SELECT 1 FROM content_source_places h WHERE h.id=s.content_source_place_id AND h.retired_at IS NULL)))) INTO counts;
 END IF;
 IF p_tab='products' THEN
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO items FROM(
 SELECT c.id AS cursor_id,c.published_at AS cursor_time,coalesce(c.catalog_product_id,c.discovered_product_id) AS id,
 CASE WHEN c.catalog_product_id IS NOT NULL THEN 'catalog' ELSE 'discovered' END AS namespace,
 coalesce(p.name,d.name) AS title,coalesce(p.image_url,d.image_url) AS image,coalesce(p.brand,d.brand) AS brand
 FROM cart_items c LEFT JOIN catalog_products p ON p.id=c.catalog_product_id LEFT JOIN discovered_products d ON d.id=c.discovered_product_id
 WHERE c.user_id=owner AND c.removed_at IS NULL AND c.published_at IS NOT NULL AND(p.status='ACTIVE' OR d.internal_status='ACTIVE')
 AND(p_time IS NULL OR(c.published_at,c.id)<(p_time,p_after)) ORDER BY c.published_at DESC,c.id DESC LIMIT p_limit) x;
 ELSE
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO items FROM(
 SELECT s.id AS cursor_id,s.published_at AS cursor_time,p.id,p.name AS title,p.category,p.city,p.country
 FROM user_place_saves s JOIN places p ON p.id=s.place_id WHERE s.user_id=owner AND s.removed_at IS NULL AND s.published_at IS NOT NULL AND (s.save_origin='direct' OR EXISTS(SELECT 1 FROM content_source_places h WHERE h.id=s.content_source_place_id AND h.retired_at IS NULL))
 AND(p_time IS NULL OR(s.published_at,s.id)<(p_time,p_after)) ORDER BY s.published_at DESC,s.id DESC LIMIT p_limit) x;
 END IF;
 RETURN jsonb_build_object('publicId',p_public,'curator',curator,'counts',counts,'items',items);
END $$;
REVOKE ALL ON FUNCTION public.public_stash_window(uuid,text,integer,timestamptz,uuid,uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_stash_window(uuid,text,integer,timestamptz,uuid,uuid,boolean) TO service_role;

-- Preserve the original contract for older API instances.
CREATE OR REPLACE FUNCTION public.public_stash_read(p_public uuid,p_tab text DEFAULT 'products',p_limit integer DEFAULT 20,p_time timestamptz DEFAULT NULL,p_after uuid DEFAULT NULL,p_preview uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF p_limit>51 THEN RAISE EXCEPTION 'Invalid page' USING ERRCODE='22023'; END IF;
 RETURN public.public_stash_window(p_public,p_tab,p_limit,p_time,p_after,p_preview,true);
END $$;
