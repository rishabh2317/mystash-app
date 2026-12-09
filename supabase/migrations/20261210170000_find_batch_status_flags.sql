BEGIN;
-- Products are aggregated by find_membership_facts. Its input only needs the
-- place memberships and progress report; avoid a second catalog/cart traversal.
CREATE FUNCTION public.find_place_membership_reports(p_user uuid,p_imports uuid[])
RETURNS TABLE(import_id uuid,saved_places bigint,missing_places bigint,found_places bigint,resolved_places bigint,unverified_places bigint,report jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH owned AS MATERIALIZED (SELECT id,content_source_id,stash_sync_state,stash_sync_attempt_id,attempt_started_at,created_at FROM user_imports WHERE user_id=p_user AND hidden_at IS NULL AND id=ANY(p_imports)),
 hypotheses AS MATERIALIZED (
  SELECT DISTINCT i.id,CASE WHEN h.place_id IS NOT NULL THEN 'p:'||h.place_id::text ELSE 'h:'||h.id::text END AS key
  FROM owned i JOIN content_source_places h ON h.content_source_id=i.content_source_id WHERE h.retired_at IS NULL
 ),
 saves AS MATERIALIZED (
  SELECT s.removed_at,CASE WHEN s.place_id IS NOT NULL THEN 'p:'||s.place_id::text ELSE 'h:'||s.content_source_place_id::text END AS key
  FROM user_place_saves s WHERE s.user_id=p_user
 ), save_keys AS (
  SELECT key, bool_or(removed_at IS NULL) AS active FROM saves GROUP BY key
 ), place_counts AS (
  SELECT h.id, count(*) AS found, count(*) FILTER (WHERE s.active) AS saved,
    count(*) FILTER (WHERE s.key IS NULL) AS missing,
    count(*) FILTER (WHERE h.key LIKE 'p:%') AS resolved,
    count(*) FILTER (WHERE h.key LIKE 'h:%') AS unverified
  FROM hypotheses h LEFT JOIN save_keys s USING(key) GROUP BY h.id
 )
 SELECT i.id,coalesce(hc.saved,0),coalesce(hc.missing,0),coalesce(hc.found,0),
   coalesce(hc.resolved,0),coalesce(hc.unverified,0),
  jsonb_build_object('source',CASE WHEN s.id IS NOT NULL THEN jsonb_build_object('processingStatus',s.processing_status,
    'mediaKind',s.media_kind,'queuedAt',s.queued_at) END,
   'progress',CASE WHEN progress.attempt_id IS NOT NULL THEN jsonb_build_object('attemptId',progress.attempt_id,
    'startedAt',progress.started_at,'finishedAt',progress.finished_at,'extractionVersion',progress.extraction_version,
    'products',progress.product_status,'places',progress.place_status,'evidenceComplete',progress.evidence_complete) END,
   'syncState',i.stash_sync_state,'syncAttemptId',i.stash_sync_attempt_id,'startedAt',coalesce(i.attempt_started_at,i.created_at))
 FROM owned i LEFT JOIN place_counts hc ON hc.id=i.id
 LEFT JOIN content_sources s ON s.id=i.content_source_id
 LEFT JOIN content_source_import_progress progress ON progress.content_source_id=i.content_source_id
$$;

REVOKE ALL ON FUNCTION public.find_place_membership_reports(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.find_membership_facts(p_user uuid,p_imports uuid[]) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH base AS MATERIALIZED (SELECT * FROM find_place_membership_reports(p_user,p_imports)),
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
CREATE FUNCTION public.find_scoped_facts(p_user uuid,p_imports uuid[]) RETURNS TABLE(fact jsonb,photo_failed boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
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
$$;
REVOKE ALL ON FUNCTION public.find_scoped_facts(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.find_outcome_memberships(p_user uuid,p_imports uuid[]) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT fact||jsonb_build_object('outcome',find_project_outcome(fact) ||
   CASE WHEN photo_failed THEN jsonb_build_object('category','attention','result','partial','canRetryExtraction',true)
        ELSE '{}'::jsonb END)
 FROM find_scoped_facts(p_user,p_imports)
$$;
-- Input-only SQL. The planner can inline this into the batch classifier and
-- omit result fields (including delay calculations) unused by history counts.
CREATE FUNCTION public.find_outcome_flags(m jsonb,p_now timestamptz)
RETURNS TABLE(category text,incomplete boolean,running boolean,failed boolean,found boolean,products text,places text,
 sync text,terminal boolean,delayed boolean,p jsonb)
LANGUAGE sql STABLE AS $$
 WITH report AS (SELECT m->'report' r), facts AS (
  SELECT r,r->'source' s,CASE WHEN r->'progress'<>'null'::jsonb AND
   (r->'source'->>'queuedAt' IS NULL OR (r->'progress'->>'startedAt')::timestamptz >= (r->'source'->>'queuedAt')::timestamptz)
   THEN r->'progress' END p FROM report
 ), branches AS (
  SELECT *,s->>'processingStatus' IN ('READY','FAILED') AS terminal,
   coalesce(p->>'products',CASE s->>'processingStatus' WHEN 'FAILED' THEN 'failed' WHEN 'READY' THEN 'complete' ELSE 'running' END) AS products,
   coalesce(p->>'places',CASE WHEN s->>'mediaKind'='WEB_PAGE' THEN 'complete' WHEN s->>'processingStatus'='FAILED' THEN 'failed' WHEN s->>'processingStatus'='READY' THEN 'complete' ELSE 'running' END) AS places,
   s IS NULL OR s='null'::jsonb OR r->>'syncState' IS NULL AS incomplete
  FROM facts
 ), state AS (
  SELECT *,coalesce(NOT terminal,true) OR products='running' OR places='running' AS running,
   products='failed' OR places='failed' OR s->>'processingStatus'='FAILED' AS failed,
   (m->>'found_products')::bigint+(m->>'found_places')::bigint+coalesce((m->>'discovery_products')::bigint,0)>0 AS found,
   CASE WHEN (p IS NOT NULL AND (r->>'syncAttemptId') IS DISTINCT FROM (p->>'attemptId'))
    OR (m->>'missing_products')::bigint+(m->>'missing_places')::bigint>0
    THEN CASE WHEN r->>'syncState'='failed' AND NOT (p IS NOT NULL AND (r->>'syncAttemptId') IS DISTINCT FROM (p->>'attemptId')) THEN 'failed' ELSE 'pending' END
    ELSE r->>'syncState' END AS sync
  FROM branches
 ), outcome AS (
  SELECT *,running AND p_now-greatest((r->>'startedAt')::timestamptz,(s->>'queuedAt')::timestamptz,(p->>'startedAt')::timestamptz)>=interval '10 minutes' AS delayed
  FROM state
 )
 SELECT CASE WHEN incomplete THEN 'attention' WHEN running THEN 'processing'
    WHEN sync='failed' OR (failed AND NOT found) THEN 'attention' WHEN sync<>'complete' THEN 'processing' ELSE 'completed' END,incomplete,running,failed,found,products,places,sync,terminal,delayed,p FROM outcome
$$;
REVOKE ALL ON FUNCTION public.find_outcome_flags(jsonb,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.find_project_outcome(m jsonb,p_now timestamptz DEFAULT statement_timestamp()) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT jsonb_build_object('version',1,
  'category',category,
  'result',CASE WHEN incomplete THEN 'failed' WHEN found THEN CASE WHEN failed THEN 'partial' ELSE 'found' END
    WHEN running THEN 'pending' WHEN failed THEN 'failed' ELSE 'empty' END,
  'products',CASE WHEN incomplete THEN 'unknown' ELSE products END,'places',CASE WHEN incomplete THEN 'unknown' ELSE places END,
  'discoveryProducts',coalesce((m->>'discovery_products')::bigint,0),'foundProducts',(m->>'found_products')::bigint,'foundPlaces',(m->>'found_places')::bigint,
  'resolvedPlaces',(m->>'resolved_places')::bigint,'unverifiedPlaces',(m->>'unverified_places')::bigint,
  'savedProducts',(m->>'saved_products')::bigint,'savedPlaces',(m->>'saved_places')::bigint,
  'stashSync',CASE WHEN incomplete THEN 'unavailable' ELSE sync END,
  'extractionActive',NOT incomplete AND running,'delayed',NOT incomplete AND delayed,
  'canRetryExtraction',CASE WHEN incomplete THEN coalesce(terminal,false) ELSE terminal AND NOT running AND failed END,
  'canRetrySaving',NOT incomplete AND terminal AND NOT running AND sync IN ('pending','failed'),
  'finishedAt',CASE WHEN NOT incomplete AND terminal AND NOT running THEN p->'finishedAt' ELSE 'null'::jsonb END)
 FROM find_outcome_flags(m,p_now)
$$;

CREATE OR REPLACE FUNCTION public.find_history_states(p_user uuid,p_source text)
RETURNS TABLE(id uuid,created_at timestamptz,category text,product_saved boolean,place_saved boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH scoped AS MATERIALIZED (
   SELECT i.id,i.created_at,i.content_source_id,i.interest_kind FROM user_imports i
   WHERE i.user_id=p_user AND i.hidden_at IS NULL AND
     (p_source='all' OR CASE WHEN i.platform IN ('image','instagram','youtube') THEN i.platform ELSE 'web' END=p_source)
 ),
 linked AS MATERIALIZED (SELECT * FROM scoped WHERE content_source_id IS NOT NULL)
 SELECT s.id,s.created_at,'attention'::text,
   s.interest_kind IS DISTINCT FROM 'place' AND EXISTS (
     SELECT FROM private_product_findings f WHERE f.user_id=p_user AND f.import_id=s.id AND f.removed_at IS NULL
   ),false
 FROM scoped s WHERE s.content_source_id IS NULL
 UNION ALL
 SELECT l.id,l.created_at,CASE WHEN f.photo_failed THEN 'attention' ELSE flags.category END,
   (f.fact->>'saved_products')::bigint>0,(f.fact->>'saved_places')::bigint>0
 FROM find_scoped_facts(p_user,ARRAY(SELECT id FROM linked)) f
 JOIN linked l ON l.id=(f.fact->>'import_id')::uuid
 CROSS JOIN LATERAL find_outcome_flags(f.fact,statement_timestamp()) flags
$$;
COMMIT;
