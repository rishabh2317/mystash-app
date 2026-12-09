BEGIN;
-- Source-less imports have no joined extraction or selected-product rows.
-- The existing outcome contract classifies a missing source as attention.
-- An owned private finding can still count as saved independently of the source.
CREATE FUNCTION public.find_history_states(p_user uuid,p_source text)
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
 SELECT l.id,l.created_at,m->'outcome'->>'category',
   (m->'outcome'->>'savedProducts')::bigint>0,(m->'outcome'->>'savedPlaces')::bigint>0
 FROM find_outcome_memberships(p_user,ARRAY(SELECT id FROM linked)) m
 JOIN linked l ON l.id=(m->>'import_id')::uuid
$$;
REVOKE ALL ON FUNCTION public.find_history_states(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX IF NOT EXISTS private_findings_active_import ON public.private_product_findings(user_id,import_id)
 WHERE removed_at IS NULL;
CREATE OR REPLACE FUNCTION public.find_history_unfiltered_page(p_user uuid,p_source text,p_limit int,p_before timestamptz,p_before_id uuid)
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
   SELECT count(*) AS total, count(*) FILTER (WHERE category='processing') AS processing,
     count(*) FILTER (WHERE category='completed') AS completed,
     count(*) FILTER (WHERE category='attention') AS attention,
     count(*) FILTER (WHERE product_saved OR place_saved) AS saved
   FROM find_history_states(p_user,p_source)
 )
 SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(item ORDER BY created_at DESC,id DESC)
     FROM find_read_rows(p_user,ARRAY(SELECT id FROM page))),'[]'::jsonb),
   'cursor',CASE WHEN (SELECT count(*) FROM keys)>p_limit THEN
     (SELECT jsonb_build_object('id',id,'created_at',created_at) FROM page ORDER BY created_at,id LIMIT 1) END,
   'counts',jsonb_build_object('all',total,'processing',processing,'completed',completed,'attention',attention,'saved',saved))
 FROM counts
$$;
REVOKE ALL ON FUNCTION public.find_history_unfiltered_page(uuid,text,int,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.find_history_scoped_page(p_user uuid,p_source text,p_filter text,p_limit int,
 p_before timestamptz,p_before_id uuid,p_counts_only boolean,p_kind text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH outcomes AS MATERIALIZED (
   SELECT id,created_at,category,(product_saved OR place_saved) AS saved
   FROM find_history_states(p_user,p_source)
   WHERE p_kind IS NULL OR (p_kind='product' AND product_saved) OR (p_kind='place' AND place_saved)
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

COMMIT;
