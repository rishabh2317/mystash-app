BEGIN;
-- Aggregate each identity once before joining to an import. An explicit removal
-- counts as present for missing-membership checks but does not count as saved.
CREATE OR REPLACE FUNCTION public.find_import_memberships(p_user uuid,p_imports uuid[])
RETURNS TABLE(import_id uuid,saved_products bigint,saved_places bigint,missing_products bigint,missing_places bigint,found_products bigint,found_places bigint,resolved_places bigint,unverified_places bigint,report jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH owned AS MATERIALIZED (SELECT id,content_source_id,stash_sync_state,stash_sync_attempt_id,attempt_started_at,created_at FROM user_imports WHERE user_id=p_user AND hidden_at IS NULL AND id=ANY(p_imports)),
 products AS MATERIALIZED (
  SELECT DISTINCT i.id,
   CASE WHEN coalesce(p.catalog_product_id,d.catalog_product_id) IS NOT NULL
    THEN 'c:'||coalesce(find_catalog_survivor(coalesce(p.catalog_product_id,d.catalog_product_id)),coalesce(p.catalog_product_id,d.catalog_product_id))::text
    ELSE 'd:'||p.discovered_product_id::text END AS key
  FROM owned i JOIN content_source_products p ON p.content_source_id=i.content_source_id
  LEFT JOIN discovered_products d ON d.id=p.discovered_product_id
  WHERE coalesce(p.catalog_product_id,p.discovered_product_id) IS NOT NULL
 ),
 cart AS MATERIALIZED (
  SELECT c.removed_at, CASE WHEN coalesce(c.catalog_product_id,d.catalog_product_id) IS NOT NULL
   THEN 'c:'||coalesce(find_catalog_survivor(coalesce(c.catalog_product_id,d.catalog_product_id)),coalesce(c.catalog_product_id,d.catalog_product_id))::text
   ELSE 'd:'||c.discovered_product_id::text END AS key
  FROM cart_items c LEFT JOIN discovered_products d ON d.id=c.discovered_product_id WHERE c.user_id=p_user
 ),
 hypotheses AS MATERIALIZED (
  SELECT DISTINCT i.id,CASE WHEN h.place_id IS NOT NULL THEN 'p:'||h.place_id::text ELSE 'h:'||h.id::text END AS key
  FROM owned i JOIN content_source_places h ON h.content_source_id=i.content_source_id WHERE h.retired_at IS NULL
 ),
 saves AS MATERIALIZED (
  SELECT s.removed_at,CASE WHEN s.place_id IS NOT NULL THEN 'p:'||s.place_id::text ELSE 'h:'||s.content_source_place_id::text END AS key
  FROM user_place_saves s WHERE s.user_id=p_user
 ), cart_keys AS (
  SELECT key, bool_or(removed_at IS NULL) AS active FROM cart GROUP BY key
 ), save_keys AS (
  SELECT key, bool_or(removed_at IS NULL) AS active FROM saves GROUP BY key
 ), product_counts AS (
  SELECT p.id, count(*) AS found, count(*) FILTER (WHERE c.active) AS saved,
    count(*) FILTER (WHERE c.key IS NULL) AS missing
  FROM products p LEFT JOIN cart_keys c USING(key) GROUP BY p.id
 ), place_counts AS (
  SELECT h.id, count(*) AS found, count(*) FILTER (WHERE s.active) AS saved,
    count(*) FILTER (WHERE s.key IS NULL) AS missing,
    count(*) FILTER (WHERE h.key LIKE 'p:%') AS resolved,
    count(*) FILTER (WHERE h.key LIKE 'h:%') AS unverified
  FROM hypotheses h LEFT JOIN save_keys s USING(key) GROUP BY h.id
 )
 SELECT i.id, coalesce(pc.saved,0), coalesce(hc.saved,0),
  coalesce(pc.missing,0), coalesce(hc.missing,0), coalesce(pc.found,0), coalesce(hc.found,0),
  coalesce(hc.resolved,0), coalesce(hc.unverified,0),
  jsonb_build_object('source',CASE WHEN s.id IS NOT NULL THEN jsonb_build_object('processingStatus',s.processing_status,
    'mediaKind',s.media_kind,'queuedAt',s.queued_at) END,
   'progress',CASE WHEN progress.attempt_id IS NOT NULL THEN jsonb_build_object('attemptId',progress.attempt_id,
    'startedAt',progress.started_at,'finishedAt',progress.finished_at,'extractionVersion',progress.extraction_version,
    'products',progress.product_status,'places',progress.place_status,'evidenceComplete',progress.evidence_complete) END,
   'syncState',i.stash_sync_state,'syncAttemptId',i.stash_sync_attempt_id,'startedAt',coalesce(i.attempt_started_at,i.created_at))
 FROM owned i LEFT JOIN product_counts pc ON pc.id=i.id LEFT JOIN place_counts hc ON hc.id=i.id
 LEFT JOIN content_sources s ON s.id=i.content_source_id
 LEFT JOIN content_source_import_progress progress ON progress.content_source_id=i.content_source_id
$$;

CREATE INDEX find_history_source_cursor_idx ON public.user_imports
  (user_id, (CASE WHEN platform IN ('image','instagram','youtube') THEN platform ELSE 'web' END), created_at DESC, id DESC)
  WHERE hidden_at IS NULL;

-- Unfiltered page reads and exact counts share a snapshot. Only the count path
-- evaluates outcomes for the whole scope. Card rendering receives at most 50 IDs.
CREATE FUNCTION public.find_history_unfiltered_page(p_user uuid,p_source text,p_limit int,p_before timestamptz,p_before_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH keys AS MATERIALIZED (
   SELECT id,created_at FROM user_imports
   WHERE user_id=p_user AND hidden_at IS NULL AND
     (p_source='all' OR CASE WHEN platform IN ('image','instagram','youtube') THEN platform ELSE 'web' END=p_source)
     AND (p_before IS NULL OR (created_at,id)<(p_before,p_before_id))
   ORDER BY created_at DESC,id DESC LIMIT p_limit+1
 ), page AS MATERIALIZED (
   SELECT * FROM keys ORDER BY created_at DESC,id DESC LIMIT p_limit
 ), counts AS (
   SELECT count(*) AS total, count(*) FILTER (WHERE m->'outcome'->>'category'='processing') AS processing,
     count(*) FILTER (WHERE m->'outcome'->>'category'='completed') AS completed,
     count(*) FILTER (WHERE m->'outcome'->>'category'='attention') AS attention,
     count(*) FILTER (WHERE (m->'outcome'->>'savedProducts')::bigint+(m->'outcome'->>'savedPlaces')::bigint>0) AS saved
   FROM find_outcome_memberships(p_user,ARRAY(SELECT id FROM user_imports WHERE user_id=p_user AND hidden_at IS NULL
     AND (p_source='all' OR CASE WHEN platform IN ('image','instagram','youtube') THEN platform ELSE 'web' END=p_source))) m
 )
 SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(item ORDER BY created_at DESC,id DESC)
     FROM find_read_rows(p_user,ARRAY(SELECT id FROM page))),'[]'::jsonb),
   'cursor',CASE WHEN (SELECT count(*) FROM keys)>p_limit THEN
     (SELECT jsonb_build_object('id',id,'created_at',created_at) FROM page ORDER BY created_at,id LIMIT 1) END,
   'counts',jsonb_build_object('all',total,'processing',processing,'completed',completed,'attention',attention,'saved',saved))
 FROM counts
$$;
REVOKE ALL ON FUNCTION public.find_history_unfiltered_page(uuid,text,int,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Status and saved filters already require the exact outcome for every scoped
-- row for counts. Reuse that pass for page keys and hydrate only returned cards.
CREATE FUNCTION public.find_history_filtered_page(p_user uuid,p_source text,p_filter text,p_limit int,
 p_before timestamptz,p_before_id uuid,p_counts_only boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH scoped AS MATERIALIZED (
   SELECT id,created_at FROM user_imports WHERE user_id=p_user AND hidden_at IS NULL AND
    (p_source='all' OR CASE WHEN platform IN ('image','instagram','youtube') THEN platform ELSE 'web' END=p_source)
 ), outcomes AS MATERIALIZED (
   SELECT s.id,s.created_at,m->'outcome'->>'category' AS category,
    (m->'outcome'->>'savedProducts')::bigint+(m->'outcome'->>'savedPlaces')::bigint>0 AS saved
   FROM find_outcome_memberships(p_user,ARRAY(SELECT id FROM scoped)) m
   JOIN scoped s ON s.id=(m->>'import_id')::uuid
 ), keys AS MATERIALIZED (
   SELECT id,created_at FROM outcomes WHERE NOT p_counts_only AND
    (category=p_filter OR (p_filter='saved' AND saved)) AND
    (p_before IS NULL OR (created_at,id)<(p_before,p_before_id))
   ORDER BY created_at DESC,id DESC LIMIT p_limit+1
 ), page AS MATERIALIZED (
   SELECT * FROM keys ORDER BY created_at DESC,id DESC LIMIT p_limit
 )
 SELECT jsonb_build_object('items',CASE WHEN p_counts_only THEN '[]'::jsonb ELSE coalesce((
   SELECT jsonb_agg(item ORDER BY created_at DESC,id DESC) FROM find_read_rows(p_user,ARRAY(SELECT id FROM page))
 ),'[]'::jsonb) END,'cursor',CASE WHEN (SELECT count(*) FROM keys)>p_limit THEN (
   SELECT jsonb_build_object('created_at',created_at,'id',id) FROM page ORDER BY created_at,id LIMIT 1
 ) END,'counts',jsonb_build_object('all',count(*),'processing',count(*) FILTER (WHERE category='processing'),
   'completed',count(*) FILTER (WHERE category='completed'),'attention',count(*) FILTER (WHERE category='attention'),
   'saved',count(*) FILTER (WHERE saved)))
 FROM outcomes
$$;
REVOKE ALL ON FUNCTION public.find_history_filtered_page(uuid,text,text,int,timestamptz,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.find_query(p_user uuid,p_mode text DEFAULT 'list',p_limit integer DEFAULT 20,
 p_before timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL,p_filter text DEFAULT 'all',p_ids uuid[] DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp
SET statement_timeout='25s' AS $$
DECLARE result jsonb;
BEGIN
 IF p_user IS NULL OR p_mode IS NULL OR p_mode NOT IN ('list','counts','batch') OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
 OR p_filter IS NULL OR p_filter NOT IN ('all','processing','completed','attention','saved')
 OR (p_before IS NULL)<>(p_before_id IS NULL)
 OR (p_mode='batch' AND (p_ids IS NULL OR cardinality(p_ids)>100)) THEN RAISE EXCEPTION 'Invalid Find query' USING ERRCODE='22023'; END IF;
 IF p_mode='list' AND p_filter='all' THEN
   RETURN public.find_history_unfiltered_page(p_user,'all',p_limit,p_before,p_before_id);
 ELSIF p_mode<>'batch' THEN
   RETURN public.find_history_filtered_page(p_user,'all',p_filter,p_limit,p_before,p_before_id,p_mode='counts');
 END IF;
 WITH selected AS (
   SELECT * FROM find_read_rows(p_user,p_ids)
   WHERE (p_filter='all' OR item->'outcome'->>'category'=p_filter OR (p_filter='saved' AND
    (item->'outcome'->>'savedProducts')::bigint+(item->'outcome'->>'savedPlaces')::bigint>0))
    AND (p_before IS NULL OR (created_at,id)<(p_before,p_before_id))
   ORDER BY created_at DESC,id DESC LIMIT 100
 )
 SELECT jsonb_build_object('items',coalesce(jsonb_agg(item ORDER BY created_at DESC,id DESC),'[]'::jsonb),
   'cursor',NULL,'counts',NULL) FROM selected
 INTO result;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.find_query_by_source(
  p_user uuid, p_source text, p_filter text DEFAULT 'all', p_limit integer DEFAULT 20,
  p_before timestamptz DEFAULT NULL, p_before_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp
SET statement_timeout='25s' AS $$
BEGIN
  IF p_user IS NULL OR p_source IS NULL OR p_source NOT IN ('all','image','instagram','youtube','web')
    OR p_filter IS NULL OR p_filter NOT IN ('all','processing','completed','attention','saved')
    OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
    OR (p_before IS NULL) <> (p_before_id IS NULL) THEN
    RAISE EXCEPTION 'Invalid Find query' USING ERRCODE='22023';
  END IF;

 IF p_filter='all' THEN
   RETURN public.find_history_unfiltered_page(p_user,p_source,p_limit,p_before,p_before_id);
 END IF;
  RETURN public.find_history_filtered_page(p_user,p_source,p_filter,p_limit,p_before,p_before_id,false);
END $$;
COMMIT;
