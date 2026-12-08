BEGIN;
ALTER TABLE public.content_source_products ADD COLUMN identity_revision integer NOT NULL DEFAULT 0;

CREATE FUNCTION public.find_advance_identity_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  NEW.identity_revision=OLD.identity_revision+1;
  RETURN NEW;
END $$;
CREATE TRIGGER find_advance_identity_revision BEFORE UPDATE ON public.content_source_products
FOR EACH ROW WHEN (ROW(OLD.name,OLD.brand,OLD.model,OLD.category,OLD.evidence->'observation')
 IS DISTINCT FROM ROW(NEW.name,NEW.brand,NEW.model,NEW.category,NEW.evidence->'observation'))
EXECUTE FUNCTION public.find_advance_identity_revision();

-- Lock the same product row as identity updates. A dispatch made before a
-- revision cannot reinsert its old links after the invalidation trigger runs.
ALTER FUNCTION public.find_commit_offers(uuid,jsonb,uuid) RENAME TO find_commit_current_offers;
REVOKE ALL ON FUNCTION public.find_commit_current_offers(uuid,jsonb,uuid) FROM service_role,PUBLIC,anon,authenticated;
CREATE FUNCTION public.find_commit_offers(p_product uuid,p_decision jsonb,p_lease uuid,p_revision integer DEFAULT 0)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM id FROM content_source_products WHERE id=p_product AND identity_revision=p_revision FOR UPDATE;
  IF FOUND THEN PERFORM find_commit_current_offers(p_product,p_decision,p_lease); END IF;
END $$;
REVOKE ALL ON FUNCTION public.find_commit_offers(uuid,jsonb,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_commit_offers(uuid,jsonb,uuid,integer) TO service_role;

CREATE FUNCTION public.find_refresh_private_snapshot() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  UPDATE private_product_findings SET snapshot=snapshot||jsonb_build_object('title',NEW.name,'brand',NEW.brand,
    'observation',NEW.evidence->'observation','exact',coalesce(NEW.catalog_product_id,NEW.discovered_product_id) IS NOT NULL)
  WHERE source_product_id=NEW.id;
  RETURN NULL;
END $$;
CREATE TRIGGER find_refresh_private_snapshot AFTER UPDATE ON public.content_source_products
FOR EACH ROW WHEN (NEW.evidence->>'refinedFinding'='true' AND
 ROW(OLD.identity_revision,OLD.catalog_product_id,OLD.discovered_product_id) IS DISTINCT FROM
 ROW(NEW.identity_revision,NEW.catalog_product_id,NEW.discovered_product_id))
EXECUTE FUNCTION public.find_refresh_private_snapshot();
REVOKE ALL ON FUNCTION public.find_refresh_private_snapshot(),public.find_advance_identity_revision() FROM PUBLIC,anon,authenticated;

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
   'discoverySeed',jsonb_build_object('brand',p.brand,'attributes',coalesce((SELECT jsonb_agg(jsonb_build_object('attribute',a->>'attribute','value',a->>'value','origin',a->>'origin'))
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

CREATE OR REPLACE FUNCTION public.find_outcome_memberships_before_scope(p_user uuid,p_imports uuid[]) RETURNS SETOF jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 RETURN QUERY WITH base AS MATERIALIZED (SELECT * FROM find_import_memberships(p_user,p_imports)),
 discovery_counts AS MATERIALIZED (
  SELECT p.content_source_id,count(*) AS count FROM content_source_products p
  WHERE p.content_source_id IN (SELECT i.content_source_id FROM base m JOIN user_imports i ON i.id=m.import_id)
   AND p.catalog_product_id IS NULL AND p.discovered_product_id IS NULL AND p.evidence->'discoveryEligible'='true'::jsonb
  GROUP BY p.content_source_id
 ),
 products AS MATERIALIZED (
  SELECT DISTINCT m.import_id,find_product_key(p.catalog_product_id,p.discovered_product_id) AS key, p.evidence->>'refinedFinding' IS DISTINCT FROM 'true' AS cart_owned
  FROM base m JOIN user_imports i ON i.id=m.import_id JOIN content_source_products p ON p.content_source_id=i.content_source_id
  WHERE p.catalog_product_id IS NOT NULL OR p.discovered_product_id IS NOT NULL
  UNION SELECT import_id,identity_key,true FROM find_selected_products(p_user,p_imports) WHERE identity_key IS NOT NULL
 ), cart AS MATERIALIZED (SELECT find_product_key(c.catalog_product_id,c.discovered_product_id) AS key,c.removed_at FROM cart_items c WHERE c.user_id=p_user),
 augmented AS (
  SELECT to_jsonb(m)||jsonb_build_object('discovery_products',coalesce(d.count,0),'selected_products',coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object('productId',substring(r.identity_key FROM 3),'title',r.title,'imageUrl',r.image_url)) FROM find_selected_products(p_user,ARRAY[m.import_id]) r WHERE r.identity_key IS NOT NULL),'[]'::jsonb),'found_products',(SELECT count(DISTINCT key) FROM products p WHERE p.import_id=m.import_id),
   'saved_products',(SELECT count(*) FROM products p WHERE p.import_id=m.import_id AND p.cart_owned AND EXISTS(SELECT 1 FROM cart c WHERE c.key=p.key AND c.removed_at IS NULL))+(SELECT count(*) FROM private_product_findings f WHERE f.user_id=p_user AND f.import_id=m.import_id AND f.removed_at IS NULL),
   'missing_products',(SELECT count(*) FROM products p WHERE p.import_id=m.import_id AND p.cart_owned AND NOT EXISTS(SELECT 1 FROM cart c WHERE c.key=p.key))) AS row FROM base m JOIN user_imports i ON i.id=m.import_id LEFT JOIN discovery_counts d ON d.content_source_id=i.content_source_id
 ) SELECT row||jsonb_build_object('outcome',find_project_outcome(row)) FROM augmented;
END $$;
CREATE OR REPLACE FUNCTION public.private_product_findings_read(p_user uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce(jsonb_agg(f.snapshot||jsonb_build_object('id',f.source_product_id,'importId',f.import_id,
  'marketProviders',(SELECT coalesce(jsonb_agg(jsonb_build_object('merchant',a->>'merchant','country',a->>'country')),'[]'::jsonb) FROM jsonb_array_elements(public.find_action_summaries(f.source_product_id)) a),
  'exact',p.evidence->>'refinedFinding'='true' AND coalesce(p.catalog_product_id,p.discovered_product_id) IS NOT NULL,'imageUrl',NULL,'sourceType','private_finding') ORDER BY f.saved_at DESC),'[]'::jsonb)
 FROM private_product_findings f JOIN content_source_products p ON p.id=f.source_product_id JOIN users u ON u.id=f.user_id
 WHERE f.user_id=p_user AND f.removed_at IS NULL AND u.deleted_at IS NULL AND u.account_status<>'DELETED';
$$;
COMMIT;
