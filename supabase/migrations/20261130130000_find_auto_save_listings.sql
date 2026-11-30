-- Materialize private membership when either half arrives: a qualified listing or its import.
CREATE FUNCTION public.find_save_listed_products() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE source uuid; product uuid; capture uuid;
BEGIN
  IF TG_TABLE_NAME = 'find_offer_decisions' THEN
    product := NEW.product_id;
    SELECT content_source_id INTO source FROM content_source_products WHERE id=product;
  ELSE
    source := NEW.content_source_id;
    capture := NEW.id;
  END IF;
  -- A concurrent import and offer commit must observe whichever transaction finished first.
  PERFORM pg_advisory_xact_lock(hashtextextended(source::text, 73019));
  IF product IS NOT NULL THEN
    UPDATE content_source_products SET evidence=coalesce(evidence,'{}'::jsonb) || '{"discoveryEligible":true}'::jsonb
    WHERE id=product AND catalog_product_id IS NULL AND discovered_product_id IS NULL
      AND evidence->>'discoveryEligible' IS DISTINCT FROM 'true'
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.actions) a WHERE (a->>'expiresAt')::timestamptz>now());
  END IF;
  WITH inserted AS (
    INSERT INTO private_product_findings(user_id,source_product_id,import_id,snapshot)
    SELECT i.user_id,p.id,i.id,jsonb_build_object('title',p.name,'brand',p.brand,
      'observation',p.evidence->'observation','frameAssets',coalesce((
        SELECT jsonb_agg(f->>'storagePath') FROM jsonb_array_elements(p.evidence->'frames') f
        WHERE f->>'storagePath' LIKE 'asset:%'),'[]'::jsonb))
    FROM user_imports i JOIN users u ON u.id=i.user_id
    JOIN content_source_products p ON p.content_source_id=i.content_source_id
    JOIN content_sources s ON s.id=p.content_source_id
    WHERE i.content_source_id=source AND i.hidden_at IS NULL AND (capture IS NULL OR i.id=capture)
      AND u.deleted_at IS NULL AND u.account_status<>'DELETED' AND (s.owner_id IS NULL OR s.owner_id=i.user_id)
      AND (product IS NULL OR p.id=product) AND p.catalog_product_id IS NULL AND p.discovered_product_id IS NULL
      AND EXISTS (SELECT 1 FROM find_offer_decisions d CROSS JOIN LATERAL jsonb_array_elements(d.actions) a
        WHERE d.product_id=p.id AND d.status='ready' AND (a->>'expiresAt')::timestamptz>now())
    ORDER BY i.user_id,p.id,i.created_at,i.id
    ON CONFLICT (user_id,source_product_id) DO NOTHING
    RETURNING id,user_id,snapshot
  )
  INSERT INTO product_media_references(asset_id,kind,reference_id)
  SELECT a.id,'preview',f.id FROM inserted f JOIN product_media_assets a ON a.source_id=source
    AND a.state='available' AND (a.owner_id IS NULL OR a.owner_id=f.user_id)
    AND (a.role='preview' OR a.role='frame' AND f.snapshot->'frameAssets' ? ('asset:'||a.id::text))
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.find_save_listed_products() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER save_listed_find AFTER INSERT OR UPDATE OF actions,status ON public.find_offer_decisions
FOR EACH ROW WHEN (NEW.status='ready' AND jsonb_array_length(NEW.actions)>0)
EXECUTE FUNCTION public.find_save_listed_products();
CREATE TRIGGER save_listed_import AFTER INSERT OR UPDATE OF content_source_id,hidden_at ON public.user_imports
FOR EACH ROW WHEN (NEW.hidden_at IS NULL AND NEW.content_source_id IS NOT NULL)
EXECUTE FUNCTION public.find_save_listed_products();

CREATE OR REPLACE FUNCTION public.product_observation_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT 3 $$;
