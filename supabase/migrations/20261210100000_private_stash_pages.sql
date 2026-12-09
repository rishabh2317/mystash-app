BEGIN;
CREATE INDEX IF NOT EXISTS stash_cart_page_idx ON public.cart_items(user_id,added_at DESC,id DESC) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS stash_finding_page_idx ON public.private_product_findings(user_id,saved_at DESC,source_product_id DESC) WHERE removed_at IS NULL;

-- Category inputs stay current when a product changes category or is merged.
CREATE FUNCTION public.stash_product_categories(p_user uuid) RETURNS TABLE(user_id uuid,id uuid,stamp timestamptz,kind text,origin text,raw text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public,pg_temp AS $$
 SELECT c.user_id,c.id,c.added_at AS stamp,'cart'::text AS kind,
   CASE WHEN c.catalog_product_id IS NULL THEN 'discovered' ELSE 'catalog' END AS origin,
   coalesce(CASE WHEN c.catalog_product_id IS NULL THEN d.category WHEN k.status='MERGED' THEN survivor.category ELSE k.category END,'') AS raw
 FROM public.cart_items c LEFT JOIN public.catalog_products k ON k.id=c.catalog_product_id
 LEFT JOIN public.catalog_products survivor ON survivor.id=CASE WHEN k.status='MERGED' THEN public.find_catalog_survivor(k.id) END
 LEFT JOIN public.discovered_products d ON d.id=c.discovered_product_id WHERE c.removed_at IS NULL AND c.user_id=p_user
 UNION ALL SELECT f.user_id,f.source_product_id,f.saved_at,'finding','finding',coalesce(f.snapshot#>>'{observation,productType}','')
 FROM public.private_product_findings f WHERE f.removed_at IS NULL AND f.user_id=p_user AND EXISTS (SELECT 1 FROM public.users u WHERE u.id=p_user AND u.deleted_at IS NULL AND u.account_status<>'DELETED')
$$;
REVOKE ALL ON FUNCTION public.stash_product_categories(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.stash_product_facets(p_user uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(g)),'[]'::jsonb) FROM (SELECT v.origin,v.raw,count(*) AS total FROM stash_product_categories(p_user) v WHERE v.user_id=p_user GROUP BY v.origin,v.raw) g
$$;
CREATE FUNCTION public.stash_product_window(p_user uuid,p_before timestamptz,p_id uuid,p_kind text,p_limit int,p_categories jsonb DEFAULT NULL)
RETURNS TABLE(id uuid, stamp timestamptz,kind text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp SET plan_cache_mode=force_custom_plan AS $$
BEGIN
 IF p_user IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 51 OR
    (p_before IS NULL)<>(p_id IS NULL) OR (p_before IS NULL)<>(p_kind IS NULL) OR p_kind NOT IN ('cart','finding')
 THEN RAISE EXCEPTION 'Invalid page' USING ERRCODE='22023'; END IF;
 IF p_categories IS NULL THEN
 RETURN QUERY SELECT * FROM (
  (SELECT c.id,c.added_at,'cart'::text FROM cart_items c WHERE c.user_id=p_user AND c.removed_at IS NULL
    AND (p_before IS NULL OR (c.added_at,c.id,'cart'::text)<(p_before,p_id,p_kind))
    ORDER BY c.added_at DESC,c.id DESC LIMIT p_limit)
  UNION ALL
  (SELECT f.source_product_id,f.saved_at,'finding'::text FROM private_product_findings f WHERE f.user_id=p_user AND f.removed_at IS NULL
    AND EXISTS (SELECT 1 FROM public.users u WHERE u.id=p_user AND u.deleted_at IS NULL AND u.account_status<>'DELETED')
    AND (p_before IS NULL OR (f.saved_at,f.source_product_id,'finding'::text)<(p_before,p_id,p_kind))
    ORDER BY f.saved_at DESC,f.source_product_id DESC LIMIT p_limit)
 ) k ORDER BY 2 DESC,1 DESC,3 DESC LIMIT p_limit;
 ELSE
 RETURN QUERY SELECT v.id,v.stamp,v.kind FROM stash_product_categories(p_user) v
 WHERE v.user_id=p_user AND (p_categories->v.origin) ? v.raw
 AND (p_before IS NULL OR (v.stamp,v.id,v.kind)<(p_before,p_id,p_kind))
 ORDER BY v.stamp DESC,v.id DESC,v.kind DESC LIMIT p_limit;
 END IF;
END $$;
CREATE FUNCTION public.stash_finding_page_read(p_user uuid,p_ids uuid[]) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce(jsonb_agg(f.snapshot||jsonb_build_object('id',f.source_product_id,'importId',f.import_id,'addedAt',f.saved_at,
  'marketProviders',(SELECT coalesce(jsonb_agg(jsonb_build_object('merchant',a->>'merchant','country',a->>'country')),'[]'::jsonb) FROM jsonb_array_elements(public.find_action_summaries(f.source_product_id)) a),
  'exact',p.evidence->>'refinedFinding'='true' AND coalesce(p.catalog_product_id,p.discovered_product_id) IS NOT NULL,'imageUrl',NULL,'sourceType','private_finding') ORDER BY f.saved_at DESC),'[]'::jsonb)
 FROM private_product_findings f JOIN content_source_products p ON p.id=f.source_product_id JOIN users u ON u.id=f.user_id
 WHERE f.source_product_id=ANY(p_ids) AND cardinality(p_ids)<=50 AND f.user_id=p_user AND f.removed_at IS NULL AND u.deleted_at IS NULL AND u.account_status<>'DELETED';
$$;
REVOKE ALL ON FUNCTION public.stash_finding_page_read(uuid,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.stash_finding_page_read(uuid,uuid[]) TO service_role;
REVOKE ALL ON FUNCTION public.stash_product_facets(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.stash_product_facets(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.stash_product_window(uuid,timestamptz,uuid,text,int,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.stash_product_window(uuid,timestamptz,uuid,text,int,jsonb) TO service_role;
CREATE INDEX IF NOT EXISTS stash_merged_catalog_parent ON public.catalog_products(merged_into_id) WHERE status='MERGED';
CREATE FUNCTION public.stash_cart_for_products(p_user uuid,p_ids uuid[]) RETURNS SETOF public.cart_items
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH RECURSIVE ids(id,depth,path) AS (
   SELECT i,0,ARRAY[i] FROM unnest(p_ids) i WHERE cardinality(p_ids)<=100
   UNION ALL SELECT c.id,ids.depth+1,ids.path||c.id FROM ids JOIN catalog_products c ON c.merged_into_id=ids.id
    WHERE c.status='MERGED' AND ids.depth<15 AND NOT c.id=ANY(ids.path)
 )
 SELECT c.* FROM cart_items c WHERE c.user_id=p_user AND c.removed_at IS NULL AND cardinality(p_ids)<=100
 AND (c.catalog_product_id IN (SELECT id FROM ids) OR c.discovered_product_id=ANY(p_ids))
$$;
REVOKE ALL ON FUNCTION public.stash_cart_for_products(uuid,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.stash_cart_for_products(uuid,uuid[]) TO service_role;

CREATE FUNCTION public.stash_catalog_membership_ids(p_user uuid,p_ids uuid[]) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT ARRAY(SELECT DISTINCT k.id FROM stash_cart_for_products(p_user,p_ids) c
 CROSS JOIN LATERAL (SELECT coalesce(find_catalog_survivor(c.catalog_product_id),c.catalog_product_id) AS id) k
 WHERE c.catalog_product_id IS NOT NULL AND k.id=ANY(p_ids))
$$;
REVOKE ALL ON FUNCTION public.stash_catalog_membership_ids(uuid,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.stash_catalog_membership_ids(uuid,uuid[]) TO service_role;
CREATE FUNCTION public.stash_owner_header(p_user uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s public_stashes;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM users WHERE id=p_user AND deleted_at IS NULL AND account_status IN ('ACTIVE','CREATED'))
 THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='P0002'; END IF;
 INSERT INTO public_stashes(user_id) VALUES(p_user) ON CONFLICT DO NOTHING;
 SELECT * INTO STRICT s FROM public_stashes WHERE user_id=p_user;
 RETURN jsonb_build_object('publicId',s.public_id,'visibility',s.visibility,'version',s.version,'products','[]'::jsonb,'places','[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.stash_owner_header(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.stash_owner_header(uuid) TO service_role;
COMMIT;
