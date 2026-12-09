BEGIN;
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
    FROM find_outcome_memberships_before_scope(p_user,p_imports) m
    JOIN user_imports i ON i.id=(m->>'import_id')::uuid AND i.user_id=p_user
    LEFT JOIN content_sources s ON s.id=i.content_source_id
  ) SELECT row||jsonb_build_object('outcome',find_project_outcome(row) ||
    CASE WHEN photo_failed THEN jsonb_build_object('category','attention','result','partial','canRetryExtraction',true)
      ELSE '{}'::jsonb END) FROM scoped;
$$;
REVOKE ALL ON FUNCTION public.find_outcome_memberships(uuid,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_outcome_memberships(uuid,uuid[]) TO service_role;
COMMIT;
