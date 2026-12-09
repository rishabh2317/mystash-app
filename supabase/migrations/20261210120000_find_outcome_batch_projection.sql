BEGIN;
-- Build product facts once per requested set. A removed membership is distinct
-- from a product that was never saved. A refined private finding counts once.
CREATE FUNCTION public.find_membership_facts(p_user uuid,p_imports uuid[]) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH base AS MATERIALIZED (SELECT * FROM find_import_memberships(p_user,p_imports)),
 owned AS MATERIALIZED (
   SELECT i.id,i.content_source_id FROM user_imports i JOIN base m ON m.import_id=i.id WHERE i.user_id=p_user
 ), selected AS MATERIALIZED (
   SELECT * FROM find_selected_products(p_user,p_imports) WHERE identity_key IS NOT NULL
 ), selected_json AS (
   SELECT import_id,jsonb_agg(DISTINCT jsonb_build_object('productId',substring(identity_key FROM 3),'title',title,'imageUrl',image_url)) AS items
   FROM selected GROUP BY import_id
 ), discovery AS (
   SELECT p.content_source_id,count(*) AS total FROM content_source_products p
   WHERE p.content_source_id IN (SELECT content_source_id FROM owned)
     AND p.catalog_product_id IS NULL AND p.discovered_product_id IS NULL AND p.evidence->'discoveryEligible'='true'::jsonb
   GROUP BY p.content_source_id
 ), products AS (
   SELECT o.id AS import_id,find_product_key(p.catalog_product_id,p.discovered_product_id) AS key,
     p.evidence->>'refinedFinding' IS DISTINCT FROM 'true' AS cart_owned
   FROM owned o JOIN content_source_products p ON p.content_source_id=o.content_source_id
   WHERE p.catalog_product_id IS NOT NULL OR p.discovered_product_id IS NOT NULL
   UNION SELECT import_id,identity_key,true FROM selected
 ), cart AS (
   SELECT find_product_key(catalog_product_id,discovered_product_id) AS key,bool_or(removed_at IS NULL) AS saved
   FROM cart_items WHERE user_id=p_user GROUP BY 1
 ), product_counts AS (
   SELECT p.import_id,count(DISTINCT p.key) AS found,count(*) FILTER(WHERE p.cart_owned AND c.saved) AS saved,
     count(*) FILTER(WHERE p.cart_owned AND c.key IS NULL) AS missing
   FROM products p LEFT JOIN cart c USING(key) GROUP BY p.import_id
 ), findings AS (
   SELECT import_id,count(*) AS saved FROM private_product_findings
   WHERE user_id=p_user AND removed_at IS NULL AND import_id IN (SELECT id FROM owned) GROUP BY import_id
 )
 SELECT to_jsonb(m)||jsonb_build_object('discovery_products',coalesce(d.total,0),'selected_products',coalesce(j.items,'[]'::jsonb),
    'found_products',coalesce(p.found,0),'saved_products',coalesce(p.saved,0)+coalesce(f.saved,0),'missing_products',coalesce(p.missing,0))
 FROM base m JOIN owned i ON i.id=m.import_id LEFT JOIN discovery d ON d.content_source_id=i.content_source_id
 LEFT JOIN selected_json j ON j.import_id=i.id LEFT JOIN product_counts p ON p.import_id=i.id LEFT JOIN findings f ON f.import_id=i.id
$$;
REVOKE ALL ON FUNCTION public.find_membership_facts(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.find_outcome_memberships_before_scope(p_user uuid,p_imports uuid[]) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT m||jsonb_build_object('outcome',find_project_outcome(m)) FROM find_membership_facts(p_user,p_imports) m
$$;
CREATE OR REPLACE FUNCTION public.find_outcome_memberships(p_user uuid,p_imports uuid[]) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH scoped AS (
    SELECT m ||
      CASE WHEN i.interest_kind='place' THEN jsonb_build_object('found_products',0,'saved_products',0,
        'missing_products',0,'discovery_products',0,'selected_products','[]'::jsonb) ELSE '{}'::jsonb END ||
      CASE WHEN i.interest_kind='product' THEN jsonb_build_object('found_places',0,'resolved_places',0,
        'unverified_places',0,'saved_places',0,'missing_places',0) ELSE '{}'::jsonb END ||
      CASE WHEN i.interest_note IS NOT NULL AND i.find_note_revision=i.intent_revision
        THEN jsonb_build_object('missing_products',0,'missing_places',0) ELSE '{}'::jsonb END AS row,
      i.interest_kind IS DISTINCT FROM 'place' AND s.processing_status='FAILED' AND s.failure_reason='exact_product_photo_unavailable' AS photo_failed
    FROM find_membership_facts(p_user,p_imports) m
    JOIN user_imports i ON i.id=(m->>'import_id')::uuid AND i.user_id=p_user
    LEFT JOIN content_sources s ON s.id=i.content_source_id
  ) SELECT row||jsonb_build_object('outcome',find_project_outcome(row) ||
    CASE WHEN photo_failed THEN jsonb_build_object('category','attention','result','partial','canRetryExtraction',true)
      ELSE '{}'::jsonb END) FROM scoped;
$$;
REVOKE ALL ON FUNCTION public.find_outcome_memberships(uuid,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_outcome_memberships(uuid,uuid[]) TO service_role;
CREATE FUNCTION public.find_history_scoped_page(p_user uuid,p_source text,p_filter text,p_limit int,
 p_before timestamptz,p_before_id uuid,p_counts_only boolean,p_kind text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH scoped AS MATERIALIZED (
   SELECT id,created_at FROM user_imports WHERE user_id=p_user AND hidden_at IS NULL AND
    (p_source='all' OR CASE WHEN platform IN ('image','instagram','youtube') THEN platform ELSE 'web' END=p_source)
 ), outcomes AS MATERIALIZED (
   SELECT s.id,s.created_at,m->'outcome'->>'category' AS category,
    (m->'outcome'->>'savedProducts')::bigint+(m->'outcome'->>'savedPlaces')::bigint>0 AS saved
   FROM find_outcome_memberships(p_user,ARRAY(SELECT id FROM scoped)) m
   JOIN scoped s ON s.id=(m->>'import_id')::uuid
   WHERE p_kind IS NULL OR (p_kind='product' AND (m->'outcome'->>'savedProducts')::bigint>0)
     OR (p_kind='place' AND (m->'outcome'->>'savedPlaces')::bigint>0)
 ), keys AS MATERIALIZED (
   SELECT id,created_at FROM outcomes WHERE NOT p_counts_only AND
    (p_filter='all' OR category=p_filter OR (p_filter='saved' AND saved)) AND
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
REVOKE ALL ON FUNCTION public.find_history_scoped_page(uuid,text,text,int,timestamptz,uuid,boolean,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.find_history_filtered_page(p_user uuid,p_source text,p_filter text,p_limit int,
 p_before timestamptz,p_before_id uuid,p_counts_only boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT find_history_scoped_page(p_user,p_source,p_filter,p_limit,p_before,p_before_id,p_counts_only,NULL)
$$;
CREATE OR REPLACE FUNCTION public.find_query_by_source_kind(p_user uuid,p_source text,p_saved_kind text,
 p_filter text DEFAULT 'all',p_limit integer DEFAULT 20,p_before timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp SET statement_timeout='25s' AS $$

BEGIN
 IF p_user IS NULL OR p_source IS NULL OR p_source NOT IN ('all','image','instagram','youtube','web')
  OR p_saved_kind IS NULL OR p_saved_kind NOT IN ('product','place')
  OR p_filter IS NULL OR p_filter NOT IN ('all','processing','completed','attention','saved')
  OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR (p_before IS NULL)<>(p_before_id IS NULL)
 THEN RAISE EXCEPTION 'Invalid Find query' USING ERRCODE='22023'; END IF;
 RETURN public.find_history_scoped_page(p_user,p_source,p_filter,p_limit,p_before,p_before_id,false,p_saved_kind);
END $$;
COMMIT;
