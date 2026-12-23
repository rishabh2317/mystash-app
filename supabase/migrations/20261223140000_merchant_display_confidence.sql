-- Project only the display decision. Keep existing owner, market, expiry and URL checks.
-- Existing decisions without this field remain unknown.
CREATE OR REPLACE FUNCTION public.find_action_summaries(p_product uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT coalesce((
    SELECT jsonb_agg(jsonb_build_object('id',a->>'id','merchant',a->>'merchant','label',a->>'label',
      'verifiedExact',a->'verifiedExact','qualification',a->>'qualification','variant',a->'evidence'->'variant','offerId',a->>'offerId','country',d.country) ORDER BY d.country,n)
    FROM find_offer_decisions d CROSS JOIN LATERAL jsonb_array_elements(d.actions) WITH ORDINALITY AS entries(a,n)
    WHERE d.product_id=p_product AND d.policy=1 AND (a->>'expiresAt')::timestamptz>now()),'[]'::jsonb) $$;
REVOKE ALL ON FUNCTION public.find_action_summaries(uuid) FROM PUBLIC, anon, authenticated;

-- A saved product can outlive the original Find in history.
CREATE OR REPLACE FUNCTION public.find_saved_shopping_options(p_user uuid, p_product uuid, p_country text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('title', f.snapshot->>'title', 'brand', f.snapshot->>'brand',
    'listings', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', a->>'id', 'merchant', a->>'merchant',
        'url', a->>'url', 'verifiedExact', a->'verifiedExact', 'qualification', a->>'qualification') ORDER BY ordinal)
      FROM (
        SELECT DISTINCT ON (entry->>'url') entry AS a, ordinal
        FROM find_offer_decisions d
        CROSS JOIN LATERAL jsonb_array_elements(d.actions) WITH ORDINALITY AS action(entry, ordinal)
        WHERE d.product_id = f.source_product_id AND d.country = p_country AND d.policy = 1
          AND d.status = 'ready' AND (entry->>'expiresAt')::timestamptz > now()
          AND entry->>'url' IS NOT NULL
        ORDER BY entry->>'url', ordinal
      ) AS unique_links
    ), '[]'::jsonb))
  FROM private_product_findings f JOIN users u ON u.id = f.user_id
  WHERE f.source_product_id = p_product AND f.user_id = p_user AND f.removed_at IS NULL
    AND u.deleted_at IS NULL AND u.account_status <> 'DELETED'
$$;
REVOKE ALL ON FUNCTION public.find_saved_shopping_options(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.find_saved_shopping_options(uuid, uuid, text) TO service_role;
