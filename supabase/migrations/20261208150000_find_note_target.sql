BEGIN;
-- Selection belongs to this private import and is settled only inside its current sync lease.
ALTER TABLE public.user_imports ADD COLUMN find_note_revision integer;
CREATE FUNCTION public.find_apply_note_target(p_user uuid,p_import uuid,p_revision integer,
  p_sync_revision bigint,p_lease uuid,p_target uuid) RETURNS boolean LANGUAGE plpgsql
SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE i user_imports; p content_source_products; h content_source_places;
BEGIN
  SELECT * INTO i FROM user_imports WHERE id=p_import AND user_id=p_user AND hidden_at IS NULL
    AND interest_note IS NOT NULL AND intent_revision=p_revision AND stash_sync_revision=p_sync_revision
    AND stash_sync_lease=p_lease AND stash_sync_until>clock_timestamp() FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_target IS NOT NULL THEN
    SELECT * INTO p FROM content_source_products WHERE id=p_target AND content_source_id=i.content_source_id
      AND i.interest_kind IS DISTINCT FROM 'place';
    IF FOUND THEN
      IF p.evidence->>'refinedFinding'='true' AND i.find_note_revision=p_revision THEN
        RETURN true;
      ELSIF coalesce(p.catalog_product_id,p.discovered_product_id) IS NOT NULL AND p.evidence->>'refinedFinding' IS DISTINCT FROM 'true' THEN
        PERFORM find_cart_put(p_user,p.catalog_product_id,CASE WHEN p.catalog_product_id IS NULL THEN p.discovered_product_id END,
          jsonb_build_object('source_surface','USER_IMPORT','source_content_source_id',i.content_source_id,'source_user_import_id',i.id),true);
      ELSIF p.evidence->>'discoveryEligible'='true' THEN
        -- Serialize with explicit save/remove of this source product; a tombstone always wins.
        PERFORM id FROM content_source_products WHERE id=p_target FOR UPDATE;
        IF NOT EXISTS(SELECT 1 FROM private_product_findings WHERE user_id=p_user AND source_product_id=p_target) THEN
          PERFORM private_product_finding_save(p_user,p_import,p_target,true);
        END IF;
      ELSE RETURN false;
      END IF;
    ELSE
      SELECT * INTO h FROM content_source_places WHERE id=p_target AND content_source_id=i.content_source_id
        AND retired_at IS NULL AND i.interest_kind IS DISTINCT FROM 'product';
      IF NOT FOUND THEN RETURN false; END IF;
      PERFORM place_attach_import(p_user,h.id,i.content_source_id,p_import);
    END IF;
  END IF;
  UPDATE user_imports SET find_note_revision=p_revision WHERE id=p_import;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.find_apply_note_target(uuid,uuid,integer,bigint,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_apply_note_target(uuid,uuid,integer,bigint,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.find_save_listed_products() RETURNS trigger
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
    WHERE i.content_source_id=source AND i.hidden_at IS NULL
      AND i.interest_kind IS DISTINCT FROM 'place' AND i.interest_note IS NULL AND (capture IS NULL OR i.id=capture)
      AND u.deleted_at IS NULL AND u.account_status<>'DELETED' AND (s.owner_id IS NULL OR s.owner_id=i.user_id)
      AND p.evidence->>'refinedFinding' IS DISTINCT FROM 'true'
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
-- A receipt and its note can be created in successive statements of one transaction.
DROP TRIGGER save_listed_import ON public.user_imports;
CREATE CONSTRAINT TRIGGER save_listed_import AFTER INSERT OR UPDATE OF content_source_id,hidden_at
ON public.user_imports DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
WHEN (NEW.hidden_at IS NULL AND NEW.content_source_id IS NOT NULL)
EXECUTE FUNCTION public.find_save_listed_products();

CREATE FUNCTION public.find_revise_note_sync() RETURNS trigger LANGUAGE plpgsql
SET search_path=public,pg_temp AS $$
BEGIN
  NEW.find_note_revision=NULL;
  NEW.stash_sync_revision=coalesce(OLD.stash_sync_revision,0)+1;
  NEW.stash_sync_state='pending';
  NEW.stash_sync_after=now();
  NEW.stash_sync_lease=NULL;
  NEW.stash_sync_until=NULL;
  RETURN NEW;
END $$;
CREATE TRIGGER find_note_sync BEFORE UPDATE OF intent_revision ON public.user_imports
FOR EACH ROW WHEN (NEW.intent_revision<>OLD.intent_revision) EXECUTE FUNCTION public.find_revise_note_sync();
REVOKE ALL ON FUNCTION public.find_revise_note_sync() FROM PUBLIC,anon,authenticated;

-- Reuse the established count query and project the owner's selection before computing completion.
ALTER FUNCTION public.find_outcome_memberships(uuid,uuid[]) RENAME TO find_outcome_memberships_before_scope;
CREATE FUNCTION public.find_outcome_memberships(p_user uuid,p_imports uuid[]) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH scoped AS (
    SELECT m ||
      CASE WHEN i.interest_kind='place' THEN jsonb_build_object('found_products',0,'saved_products',0,
        'missing_products',0,'discovery_products',0,'selected_products','[]'::jsonb) ELSE '{}'::jsonb END ||
      CASE WHEN i.interest_kind='product' THEN jsonb_build_object('found_places',0,'resolved_places',0,
        'unverified_places',0,'saved_places',0,'missing_places',0) ELSE '{}'::jsonb END ||
      CASE WHEN i.interest_note IS NOT NULL AND i.find_note_revision=i.intent_revision
        THEN jsonb_build_object('missing_products',0,'missing_places',0) ELSE '{}'::jsonb END AS row
    FROM find_outcome_memberships_before_scope(p_user,p_imports) m
    JOIN user_imports i ON i.id=(m->>'import_id')::uuid AND i.user_id=p_user
  ) SELECT row||jsonb_build_object('outcome',find_project_outcome(row)) FROM scoped;
$$;
REVOKE ALL ON FUNCTION public.find_outcome_memberships(uuid,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_outcome_memberships(uuid,uuid[]) TO service_role;
COMMIT;
