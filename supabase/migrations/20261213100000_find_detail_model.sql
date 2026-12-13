-- Include the extracted model in the existing owner-scoped product projection.
CREATE OR REPLACE FUNCTION public.find_detail(p_user uuid,p_import uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp SET statement_timeout='25s' AS $$
DECLARE result jsonb; source uuid;
BEGIN
 SELECT item,(item->>'contentSourceId')::uuid INTO result,source FROM find_read_rows(p_user,ARRAY[p_import]);
 IF result IS NULL THEN RAISE EXCEPTION 'find_not_found' USING ERRCODE='P0002'; END IF;
 WITH cart AS MATERIALIZED (
  SELECT find_product_key(c.catalog_product_id,c.discovered_product_id) AS key,
   bool_or(c.removed_at IS NULL) AS saved,bool_or(c.removed_at IS NOT NULL) AS removed FROM cart_items c WHERE c.user_id=p_user GROUP BY 1
 ), saves AS MATERIALIZED (
  SELECT CASE WHEN s.place_id IS NOT NULL THEN 'p:'||s.place_id::text ELSE 'h:'||s.content_source_place_id::text END AS key,
   bool_or(s.removed_at IS NULL) AS saved,bool_or(s.removed_at IS NOT NULL) AS removed FROM user_place_saves s WHERE s.user_id=p_user GROUP BY 1
 )
 SELECT result||jsonb_build_object(
  'products',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'title',p.name,'imageUrl',p.image,'observation',p.evidence->'observation','listingActions',public.find_action_summaries(p.id),
   'offerMarkets', coalesce((SELECT jsonb_object_agg(d.country,
     CASE WHEN d.status='ready' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d.actions) a
       WHERE (a->>'expiresAt')::timestamptz>now()) THEN 'expired' ELSE d.status END)
     FROM find_offer_decisions d WHERE d.product_id=p.id),'{}'::jsonb),
   'distinctInstance',p.evidence->>'refinedFinding'='true' OR jsonb_typeof(p.evidence->'objectRegions')='array' AND p.evidence->'objectRegions'<>'[]'::jsonb,
   'privateFinding',(p.evidence->>'refinedFinding'='true' OR p.catalog_product_id IS NULL AND p.discovered_product_id IS NULL) AND p.evidence->>'discoveryEligible'='true',
   'privateSaved',f.id IS NOT NULL AND f.removed_at IS NULL,
   'discoverySeed',jsonb_build_object('brand',p.brand,'model',p.model,'attributes',coalesce((SELECT jsonb_agg(jsonb_build_object('attribute',a->>'attribute','value',a->>'value','origin',a->>'origin'))
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p.evidence->'attributes')='array' THEN p.evidence->'attributes' ELSE '[]'::jsonb END) a
    WHERE a->>'attribute' IN ('brand','brandText') AND a->>'origin' IN ('source_text','observed')),'[]'::jsonb)),
   'catalogProductId',CASE WHEN p.catalog_product_id IS NOT NULL THEN coalesce(find_catalog_survivor(p.catalog_product_id),p.catalog_product_id) END,
   'discoveredProductId',p.discovered_product_id,'identityKey',CASE WHEN p.catalog_product_id IS NOT NULL OR p.discovered_product_id IS NOT NULL THEN find_product_key(p.catalog_product_id,p.discovered_product_id) END,
   'matchKind',CASE WHEN p.catalog_product_id IS NOT NULL OR p.discovered_product_id IS NOT NULL THEN 'exact' ELSE coalesce(p.match_assessment->>'kind','unable_to_identify') END,
   'saved',CASE WHEN p.evidence->>'refinedFinding'='true' THEN f.id IS NOT NULL AND f.removed_at IS NULL ELSE coalesce(c.saved,false) END,
   'removed',CASE WHEN p.evidence->>'refinedFinding'='true' THEN f.removed_at IS NOT NULL ELSE coalesce(c.removed,false) AND NOT coalesce(c.saved,false) END) ORDER BY p.position,p.id)
   FROM content_source_products p LEFT JOIN private_product_findings f ON f.source_product_id=p.id AND f.user_id=p_user LEFT JOIN cart c ON c.key=find_product_key(p.catalog_product_id,p.discovered_product_id)
   WHERE p.content_source_id=source),'[]'::jsonb),
  'places',coalesce((SELECT jsonb_agg(jsonb_build_object('id',h.id,'name',h.extracted_name,'placeId',h.place_id,
   'resolution',h.resolution_state,'locality',h.locality,'city',h.city,
   'saved',coalesce(s.saved,false),'removed',coalesce(s.removed,false) AND NOT coalesce(s.saved,false)) ORDER BY h.id)
   FROM content_source_places h LEFT JOIN saves s ON s.key=CASE WHEN h.place_id IS NOT NULL THEN 'p:'||h.place_id::text ELSE 'h:'||h.id::text END
   WHERE h.content_source_id=source AND h.retired_at IS NULL),'[]'::jsonb),
  'savedSuggestions',coalesce((SELECT jsonb_agg(jsonb_build_object('sourceProductId',r.source_product_id,'candidateKey',r.candidate_key,
   'identityKey',r.identity_key,'title',r.title,'imageUrl',r.image_url,'matchKind','similar',
   'saved',coalesce(c.saved,false),'removed',coalesce(c.removed,false) AND NOT coalesce(c.saved,false)) ORDER BY r.source_product_id,r.candidate_key)
   FROM find_selected_products(p_user,ARRAY[p_import]) r LEFT JOIN cart c ON c.key=r.identity_key WHERE r.identity_key IS NOT NULL),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;
