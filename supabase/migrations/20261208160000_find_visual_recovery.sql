BEGIN;
ALTER TABLE public.content_sources ADD COLUMN find_visual_recovery_at timestamptz;
CREATE FUNCTION public.find_claim_visual_recovery(p_source uuid,p_attempt uuid,p_import uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE target uuid;
BEGIN
  PERFORM import_work_assert();
  IF NOT import_work_current(p_source,p_attempt) OR NOT EXISTS (
    SELECT 1 FROM user_imports WHERE id=p_import AND content_source_id=p_source
      AND hidden_at IS NULL AND interest_kind IS DISTINCT FROM 'place') THEN RETURN NULL; END IF;
  -- Only an observed identity rejection qualifies. Empty inventory and outages do not.
  SELECT p.id INTO target FROM content_source_products p
    WHERE p.content_source_id=p_source AND p.catalog_product_id IS NULL AND p.discovered_product_id IS NULL
      AND EXISTS(SELECT 1 FROM find_offer_decisions d WHERE d.product_id=p.id AND d.status='exhausted'
        AND d.reason IN ('identifier_collision','model_conflict','variant_missing','variant_conflict','identity_incompatible'))
      AND NOT EXISTS(SELECT 1 FROM find_offer_decisions d WHERE d.product_id=p.id AND d.status IN ('pending','ready'))
    ORDER BY p.position,p.id LIMIT 1;
  IF target IS NULL THEN RETURN NULL; END IF;
  UPDATE content_sources SET find_visual_recovery_at=clock_timestamp() WHERE id=p_source
    AND media_kind='VIDEO' AND processing_status='PROCESSING' AND find_visual_recovery_at IS NULL;
  IF FOUND THEN RETURN target; END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.find_claim_visual_recovery(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_claim_visual_recovery(uuid,uuid,uuid) TO service_role;
COMMIT;
