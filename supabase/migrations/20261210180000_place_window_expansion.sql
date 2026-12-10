BEGIN;
CREATE OR REPLACE FUNCTION public.stash_place_window(p_user uuid,p_before timestamptz,p_id uuid,p_limit integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp SET plan_cache_mode=force_custom_plan AS $$
DECLARE result jsonb;
BEGIN
 IF p_user IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR (p_before IS NULL)<>(p_id IS NULL)
 THEN RAISE EXCEPTION 'Invalid Places page' USING ERRCODE='22023'; END IF;
 WITH RECURSIVE seed AS MATERIALIZED (
   SELECT id,created_at,place_id,content_source_id FROM user_place_saves
   WHERE user_id=p_user AND removed_at IS NULL AND (p_before IS NULL OR (created_at,id)<(p_before,p_id))
   ORDER BY created_at DESC,id DESC LIMIT p_limit+1
 ), page AS MATERIALIZED (
   SELECT * FROM seed ORDER BY created_at DESC,id DESC LIMIT p_limit
 ), reachable(kind,id) AS (
   SELECT 'save'::text,id FROM page
   UNION
   SELECT next.kind,next.id FROM reachable r CROSS JOIN LATERAL (
     -- Visit each source once, irrespective of its number of unresolved mentions.
     SELECT 'source',s.content_source_id FROM user_place_saves s
     WHERE r.kind='save' AND s.id=r.id AND s.user_id=p_user AND s.place_id IS NULL AND s.content_source_id IS NOT NULL
     UNION ALL
     SELECT 'save',s.id FROM user_place_saves s WHERE r.kind='source' AND s.user_id=p_user
       AND s.removed_at IS NULL AND s.place_id IS NULL AND s.content_source_id=r.id
     UNION ALL
     SELECT CASE WHEN s.place_id IS NULL THEN 'resolved' ELSE 'unresolved' END,a.content_source_place_id
     FROM user_place_saves s JOIN user_place_save_sources a ON a.user_id=p_user AND a.save_id=s.id
     WHERE r.kind='save' AND s.id=r.id AND s.user_id=p_user
     UNION ALL
     SELECT 'save',s.id FROM user_place_save_sources a JOIN user_place_saves s ON s.id=a.save_id AND s.user_id=p_user
     WHERE r.kind IN ('resolved','unresolved') AND a.user_id=p_user AND a.content_source_place_id=r.id
       AND s.removed_at IS NULL AND (s.place_id IS NULL)=(r.kind='unresolved')
   ) AS next(kind,id)
 ), members AS (SELECT id FROM reachable WHERE kind='save')
 SELECT jsonb_build_object('revision',stash_place_revision(p_user),'keys',coalesce((SELECT jsonb_agg(id ORDER BY created_at DESC,id DESC) FROM page),'[]'::jsonb),
   'members',coalesce((SELECT jsonb_agg(id) FROM members),'[]'::jsonb),
   'next',CASE WHEN (SELECT count(*) FROM seed)>p_limit THEN (SELECT jsonb_build_object('id',id,'stamp',created_at)
     FROM page ORDER BY created_at,id LIMIT 1) END) INTO result;
 RETURN result;
END $$;
COMMIT;
