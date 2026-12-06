-- Project only the merchants on the requested page, using the same live listing
-- actions and product order as Find detail. Never return the listing URLs here.
CREATE FUNCTION public.find_history_merchants(p_user uuid, p_ids uuid[], p_country text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public,pg_temp AS $$
  WITH merchants AS (
    SELECT DISTINCT ON (i.id, a->>'merchant')
      i.id, a->>'merchant' AS merchant, p.position, p.id AS product_id, ordinal
    FROM user_imports i
    JOIN content_source_products p ON p.content_source_id = i.content_source_id
    CROSS JOIN LATERAL jsonb_array_elements(public.find_action_summaries(p.id))
      WITH ORDINALITY AS actions(a, ordinal)
    WHERE i.user_id = p_user AND i.hidden_at IS NULL AND i.id = ANY(p_ids)
      AND a->>'country' = p_country AND nullif(a->>'merchant','') IS NOT NULL
    ORDER BY i.id, a->>'merchant', p.position, p.id, ordinal
  ), grouped AS (
    SELECT id, jsonb_agg(merchant ORDER BY position, product_id, ordinal) AS providers
    FROM merchants GROUP BY id
  )
  SELECT coalesce(jsonb_object_agg(id, providers), '{}'::jsonb) FROM grouped
$$;
REVOKE ALL ON FUNCTION public.find_history_merchants(uuid,uuid[],text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_history_merchants(uuid,uuid[],text) TO service_role;
