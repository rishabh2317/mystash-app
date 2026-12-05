BEGIN;
CREATE OR REPLACE FUNCTION public.find_source_summaries(p_user uuid,p_kind text DEFAULT 'product',p_limit integer DEFAULT 20,
 p_before timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp SET statement_timeout='25s' AS $$
DECLARE response jsonb;
BEGIN
 IF p_user IS NULL OR p_kind IS NULL OR p_kind NOT IN ('product','place') OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
  OR (p_before IS NULL)<>(p_before_id IS NULL) THEN RAISE EXCEPTION 'Invalid source summary query' USING ERRCODE='22023'; END IF;
 WITH eligible AS MATERIALIZED (
  SELECT * FROM public.find_read_rows(p_user)
  WHERE CASE WHEN p_kind='product' THEN (item->'outcome'->>'savedProducts')::bigint>0
    ELSE (item->'outcome'->>'savedPlaces')::bigint>0 END
 ), selected AS MATERIALIZED (
  SELECT * FROM eligible WHERE p_before IS NULL OR (created_at,id)<(p_before,p_before_id)
  ORDER BY created_at DESC,id DESC LIMIT p_limit+1
 ), page AS MATERIALIZED (SELECT * FROM selected ORDER BY created_at DESC,id DESC LIMIT p_limit),
 page_ids AS (SELECT coalesce(array_agg(id),ARRAY[]::uuid[]) AS ids FROM page),
 saved_cart AS MATERIALIZED (
  SELECT DISTINCT public.find_product_key(c.catalog_product_id,c.discovered_product_id) AS key
  FROM cart_items c WHERE c.user_id=p_user AND c.removed_at IS NULL
 ), saved_places AS MATERIALIZED (
  SELECT DISTINCT CASE WHEN s.place_id IS NOT NULL THEN 'p:'||s.place_id::text ELSE 'h:'||s.content_source_place_id::text END AS key
  FROM user_place_saves s WHERE s.user_id=p_user AND s.removed_at IS NULL
 ), preview_candidates AS (
  SELECT p.id AS import_id,'product:'||public.find_product_key(c.catalog_product_id,c.discovered_product_id) AS key,
   0 AS priority,c.image AS media,c.id AS product_id
  FROM page p JOIN content_source_products c ON c.content_source_id=(p.item->>'contentSourceId')::uuid
  JOIN saved_cart s ON s.key=public.find_product_key(c.catalog_product_id,c.discovered_product_id)
  WHERE c.catalog_product_id IS NOT NULL OR c.discovered_product_id IS NOT NULL
  UNION ALL
  SELECT p.id,'product:f:'||f.source_product_id,0,c.image,c.id
  FROM page p JOIN private_product_findings f ON f.import_id=p.id AND f.user_id=p_user AND f.removed_at IS NULL
  JOIN content_source_products c ON c.id=f.source_product_id
  UNION ALL
  SELECT r.import_id,'product:'||r.identity_key,1,r.image_url,NULL::uuid
  FROM public.find_selected_products(p_user,(SELECT ids FROM page_ids)) r JOIN saved_cart s ON s.key=r.identity_key
  UNION ALL
  SELECT p.id,'place:'||coalesce(h.place_id,h.id)::text,2,p.item->>'thumbnailUrl',NULL::uuid
  FROM page p JOIN content_source_places h ON h.content_source_id=(p.item->>'contentSourceId')::uuid AND h.retired_at IS NULL
  JOIN saved_places s ON s.key=CASE WHEN h.place_id IS NOT NULL THEN 'p:'||h.place_id::text ELSE 'h:'||h.id::text END
 ), providers AS (
  SELECT DISTINCT c.import_id, a->>'country' AS country, a->>'merchant' AS merchant
  FROM preview_candidates c
  CROSS JOIN LATERAL jsonb_array_elements(public.find_action_summaries(c.product_id)) a
  WHERE c.product_id IS NOT NULL AND a->>'merchant' IS NOT NULL
 ), preview_unique AS (
  SELECT DISTINCT ON (import_id,key) import_id,key,media FROM preview_candidates ORDER BY import_id,key,priority
 ), previews AS (
  SELECT import_id,row_number() OVER(PARTITION BY import_id ORDER BY key) AS ordinal,
   CASE WHEN media ~ '^https://[^/@?#]+(/[^?#]*)?$' AND media !~* 'find-private-images|[?&](token|signature)='
     AND position('?' IN media)=0 AND position('#' IN media)=0 THEN to_jsonb(media) ELSE 'null'::jsonb END AS safe_image
  FROM preview_unique
 )
 SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(jsonb_build_object(
  'id',p.id,'createdAt',p.created_at,'title',p.item->'title','sourceType',p.item->'sourceType',
  'youtubeId', CASE WHEN p.item->>'sourceType'='youtube' THEN
    (SELECT external_id FROM content_sources WHERE id=(p.item->>'contentSourceId')::uuid AND external_id ~ '^[A-Za-z0-9_-]{11}$') END,
  'savedProducts',(p.item->'outcome'->>'savedProducts')::bigint,
  'savedPlaces',(p.item->'outcome'->>'savedPlaces')::bigint,
  'marketProviders',coalesce((SELECT jsonb_agg(jsonb_build_object('country',m.country,'merchant',m.merchant)
    ORDER BY m.country,m.merchant) FROM providers m WHERE m.import_id=p.id),'[]'::jsonb),
  'images',coalesce((SELECT jsonb_agg(r.safe_image ORDER BY r.ordinal)
    FROM previews r WHERE r.import_id=p.id AND r.ordinal<=4),'[]'::jsonb)
 ) ORDER BY p.created_at DESC,p.id DESC) FROM page p),'[]'::jsonb),
  'cursor',CASE WHEN (SELECT count(*) FROM selected)>p_limit THEN
   (SELECT jsonb_build_object('created_at',created_at,'id',id) FROM page ORDER BY created_at,id LIMIT 1) END)
 INTO response;
 RETURN response;
END $$;

CREATE OR REPLACE FUNCTION public.private_product_findings_read(p_user uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce(jsonb_agg(f.snapshot||jsonb_build_object('id',f.source_product_id,'importId',f.import_id,
  'marketProviders',(SELECT coalesce(jsonb_agg(jsonb_build_object('merchant',a->>'merchant','country',a->>'country')),'[]'::jsonb) FROM jsonb_array_elements(public.find_action_summaries(f.source_product_id)) a),
  'imageUrl',NULL,'sourceType','private_finding') ORDER BY f.saved_at DESC),'[]'::jsonb)
 FROM private_product_findings f JOIN users u ON u.id=f.user_id
 WHERE f.user_id=p_user AND f.removed_at IS NULL AND u.deleted_at IS NULL AND u.account_status<>'DELETED';
$$;
COMMIT;
