BEGIN;
-- No backfill: new observations live in the existing owner-scoped evidence envelope.
ALTER TABLE public.content_source_products ADD CONSTRAINT product_observation_version
 CHECK (NOT (evidence ? 'observation') OR evidence->'observation' IS NULL OR evidence->'observation'='null'::jsonb OR evidence->'observation'->>'version'='1');
ALTER TABLE public.canonical_products ADD COLUMN page_evidence jsonb, ADD COLUMN page_description text;
CREATE TABLE public.product_media_assets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_id uuid NOT NULL REFERENCES public.content_sources(id),
 owner_id uuid, role text NOT NULL CHECK(role IN ('master','preview','frame')),
 bucket text NOT NULL CHECK(bucket IN ('find-private-images','ingest-frames')),
 object_path text NOT NULL, sha256 text NOT NULL CHECK(sha256~'^[a-f0-9]{64}$'),
 byte_size bigint NOT NULL CHECK(byte_size>0), revision bigint NOT NULL DEFAULT 1,
 state text NOT NULL DEFAULT 'available' CHECK(state IN ('available','deleting','deleted')),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(bucket,object_path)
);
CREATE TABLE public.product_media_references (
 asset_id uuid NOT NULL REFERENCES public.product_media_assets(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('evidence','preview','job','retry','keep_original')),
 reference_id uuid NOT NULL, PRIMARY KEY(asset_id,kind,reference_id)
);
ALTER TABLE public.product_media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_media_references ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_media_assets, public.product_media_references FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.product_media_assets, public.product_media_references TO service_role;
CREATE FUNCTION public.product_media_register(p_source uuid,p_role text,p_bucket text,p_path text,p_digest text,p_size bigint) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE asset uuid; owner uuid;
BEGIN
 SELECT owner_id INTO owner FROM content_sources WHERE id=p_source FOR UPDATE;
 IF NOT FOUND OR p_path LIKE '%..%' OR p_path LIKE '%://%' OR p_path NOT LIKE coalesce(owner::text,p_source::text)||'/%'
 OR (p_bucket='find-private-images' AND owner IS NULL) THEN RAISE EXCEPTION 'media_source_invalid' USING ERRCODE='23514';END IF;
 INSERT INTO product_media_assets(source_id,owner_id,role,bucket,object_path,sha256,byte_size)
 VALUES(p_source,owner,p_role,p_bucket,p_path,p_digest,p_size)
 ON CONFLICT(bucket,object_path) DO UPDATE SET byte_size=EXCLUDED.byte_size
 WHERE product_media_assets.sha256=EXCLUDED.sha256 AND product_media_assets.source_id=p_source AND product_media_assets.state='available'
 RETURNING id INTO asset;
 IF asset IS NULL THEN RAISE EXCEPTION 'media_conflict' USING ERRCODE='23514';END IF;
 INSERT INTO product_media_references(asset_id,kind,reference_id) VALUES(asset,CASE WHEN p_role='preview' THEN 'preview' ELSE 'evidence' END,p_source) ON CONFLICT DO NOTHING;
 RETURN asset;
END $$;
REVOKE ALL ON FUNCTION public.product_media_register(uuid,text,text,text,text,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.product_media_register(uuid,text,text,text,text,bigint) TO service_role;
CREATE FUNCTION public.find_product_image(p_user uuid,p_import uuid,p_product uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT jsonb_build_object('bucket',a.bucket,'path',a.object_path,'revision',a.revision)
 FROM user_imports i JOIN users u ON u.id=i.user_id JOIN content_source_products p ON p.content_source_id=i.content_source_id
 JOIN product_media_assets a ON a.source_id=i.content_source_id AND a.state='available'
 WHERE i.id=p_import AND i.user_id=p_user AND i.hidden_at IS NULL AND p.id=p_product AND u.deleted_at IS NULL AND u.account_status<>'DELETED'
 AND (a.owner_id IS NULL OR a.owner_id=p_user) AND (a.role='preview' OR (a.role='frame' AND EXISTS(
   SELECT 1 FROM jsonb_array_elements(coalesce(p.evidence->'frames','[]')) f WHERE f->>'storagePath'='asset:'||a.id::text)))
 ORDER BY (a.role='preview') DESC,a.created_at DESC LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.find_product_image(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_product_image(uuid,uuid,uuid) TO service_role;
-- Dry-run only. Missing/inconsistent job state always retains bytes. This function never deletes.
CREATE FUNCTION public.product_media_retention_preview() RETURNS TABLE(asset_id uuid,byte_size bigint,role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT a.id,a.byte_size,a.role FROM product_media_assets a JOIN content_sources s ON s.id=a.source_id
 JOIN content_source_import_progress p ON p.content_source_id=s.id
 WHERE a.state='available' AND s.processing_status='READY' AND NOT p.lease_active
 AND p.product_status='complete' AND p.place_status='complete' AND p.finished_at<now()-interval '7 days'
 AND NOT EXISTS(SELECT 1 FROM product_media_references r WHERE r.asset_id=a.id)
 AND NOT EXISTS(SELECT 1 FROM find_image_assets f WHERE f.source_id=s.id AND
   (f.state NOT IN ('accepted','deleted') OR f.upload_expires_at>now() OR f.verify_until>now()));
$$;
REVOKE ALL ON FUNCTION public.product_media_retention_preview() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.product_media_retention_preview() TO service_role;
CREATE TABLE public.private_product_findings (
 id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 source_product_id uuid NOT NULL REFERENCES public.content_source_products(id) ON DELETE CASCADE,
 import_id uuid REFERENCES public.user_imports(id) ON DELETE SET NULL,
 snapshot jsonb NOT NULL,
 saved_at timestamptz NOT NULL DEFAULT now(), removed_at timestamptz,
 PRIMARY KEY(user_id,source_product_id)
);
ALTER TABLE public.private_product_findings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.private_product_findings FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.private_product_findings TO service_role;
CREATE FUNCTION public.private_product_finding_save(p_user uuid,p_import uuid,p_product uuid,p_saved boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM 1 FROM user_imports i JOIN content_source_products p ON p.content_source_id=i.content_source_id
 WHERE i.id=p_import AND i.user_id=p_user AND i.hidden_at IS NULL AND p.id=p_product
 AND p.evidence->>'discoveryEligible'='true' FOR UPDATE OF i,p;
 IF NOT FOUND THEN RAISE EXCEPTION 'finding_not_found' USING ERRCODE='P0002'; END IF;
 INSERT INTO private_product_findings(user_id,source_product_id,import_id,snapshot,removed_at)
 SELECT p_user,p_product,p_import,jsonb_build_object('title',p.name,'brand',p.brand,'observation',p.evidence->'observation','frameAssets',coalesce((SELECT jsonb_agg(f->>'storagePath') FROM jsonb_array_elements(coalesce(p.evidence->'frames','[]')) f WHERE f->>'storagePath' LIKE 'asset:%'),'[]'::jsonb)),CASE WHEN NOT p_saved THEN now() END
 FROM content_source_products p WHERE p.id=p_product
 ON CONFLICT(user_id,source_product_id) DO UPDATE SET removed_at=CASE WHEN p_saved THEN NULL ELSE now() END;
 INSERT INTO product_media_references(asset_id,kind,reference_id)
 SELECT a.id,'preview',f.id FROM private_product_findings f JOIN content_source_products p ON p.id=f.source_product_id
 JOIN product_media_assets a ON a.source_id=p.content_source_id AND a.state='available'
 WHERE f.user_id=p_user AND f.source_product_id=p_product AND f.removed_at IS NULL
 AND (a.role='preview' OR a.role='frame' AND f.snapshot->'frameAssets' ? ('asset:'||a.id::text)) ON CONFLICT DO NOTHING;
 DELETE FROM product_media_references r USING private_product_findings f WHERE r.kind='preview' AND r.reference_id=f.id
 AND f.user_id=p_user AND f.source_product_id=p_product AND f.removed_at IS NOT NULL;
 RETURN jsonb_build_object('saved',p_saved);
END $$;
CREATE FUNCTION public.private_product_findings_read(p_user uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce(jsonb_agg(f.snapshot||jsonb_build_object('id',f.source_product_id,'importId',f.import_id,
  'imageUrl',NULL,'sourceType','private_finding') ORDER BY f.saved_at DESC),'[]'::jsonb)
 FROM private_product_findings f JOIN users u ON u.id=f.user_id
 WHERE f.user_id=p_user AND f.removed_at IS NULL AND u.deleted_at IS NULL AND u.account_status<>'DELETED';
$$;
CREATE FUNCTION public.private_product_finding_remove(p_user uuid,p_product uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
 UPDATE private_product_findings SET removed_at=now() WHERE user_id=p_user AND source_product_id=p_product;
 DELETE FROM product_media_references r USING private_product_findings f WHERE r.kind='preview' AND r.reference_id=f.id
 AND f.user_id=p_user AND f.source_product_id=p_product;
$$;
CREATE FUNCTION public.private_product_preview_keep(p_path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM product_media_assets a JOIN content_source_products p ON p.content_source_id=a.source_id
 JOIN private_product_findings f ON f.source_product_id=p.id AND f.user_id=a.owner_id
 JOIN users u ON u.id=f.user_id WHERE a.object_path=p_path AND a.role='preview' AND a.state='available'
 AND f.removed_at IS NULL AND u.deleted_at IS NULL AND u.account_status<>'DELETED');
$$;
CREATE FUNCTION public.private_product_finding_image(p_user uuid,p_product uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT jsonb_build_object('bucket',a.bucket,'path',a.object_path,'revision',a.revision)
 FROM private_product_findings f JOIN content_source_products p ON p.id=f.source_product_id
 JOIN product_media_assets a ON a.source_id=p.content_source_id AND a.state='available' AND (a.role='preview' AND a.owner_id=p_user OR a.role='frame' AND (a.owner_id IS NULL OR a.owner_id=p_user) AND f.snapshot->'frameAssets' ? ('asset:'||a.id::text))
 JOIN users u ON u.id=f.user_id WHERE f.user_id=p_user AND f.source_product_id=p_product AND f.removed_at IS NULL
 AND u.deleted_at IS NULL AND u.account_status<>'DELETED' ORDER BY a.created_at DESC LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.private_product_finding_remove(uuid,uuid),public.private_product_preview_keep(text),public.private_product_finding_image(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.private_product_finding_remove(uuid,uuid),public.private_product_preview_keep(text),public.private_product_finding_image(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.private_product_finding_save(uuid,uuid,uuid,boolean),public.private_product_findings_read(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.private_product_finding_save(uuid,uuid,uuid,boolean),public.private_product_findings_read(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.find_outcome_memberships(p_user uuid,p_imports uuid[]) RETURNS SETOF jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 RETURN QUERY WITH base AS MATERIALIZED (SELECT * FROM find_import_memberships(p_user,p_imports)),
 discovery_counts AS MATERIALIZED (
  SELECT p.content_source_id,count(*) AS count FROM content_source_products p
  WHERE p.content_source_id IN (SELECT i.content_source_id FROM base m JOIN user_imports i ON i.id=m.import_id)
   AND p.catalog_product_id IS NULL AND p.discovered_product_id IS NULL AND p.evidence->'discoveryEligible'='true'::jsonb
  GROUP BY p.content_source_id
 ),
 products AS MATERIALIZED (
  SELECT DISTINCT m.import_id,find_product_key(p.catalog_product_id,p.discovered_product_id) AS key
  FROM base m JOIN user_imports i ON i.id=m.import_id JOIN content_source_products p ON p.content_source_id=i.content_source_id
  WHERE p.catalog_product_id IS NOT NULL OR p.discovered_product_id IS NOT NULL
  UNION SELECT import_id,identity_key FROM find_selected_products(p_user,p_imports) WHERE identity_key IS NOT NULL
 ), cart AS MATERIALIZED (SELECT find_product_key(c.catalog_product_id,c.discovered_product_id) AS key,c.removed_at FROM cart_items c WHERE c.user_id=p_user),
 augmented AS (
  SELECT to_jsonb(m)||jsonb_build_object('discovery_products',coalesce(d.count,0),'selected_products',coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object('productId',substring(r.identity_key FROM 3),'title',r.title,'imageUrl',r.image_url)) FROM find_selected_products(p_user,ARRAY[m.import_id]) r WHERE r.identity_key IS NOT NULL),'[]'::jsonb),'found_products',(SELECT count(*) FROM products p WHERE p.import_id=m.import_id),
   'saved_products',(SELECT count(*) FROM products p WHERE p.import_id=m.import_id AND EXISTS(SELECT 1 FROM cart c WHERE c.key=p.key AND c.removed_at IS NULL))+(SELECT count(*) FROM private_product_findings f WHERE f.user_id=p_user AND f.import_id=m.import_id AND f.removed_at IS NULL),
   'missing_products',(SELECT count(*) FROM products p WHERE p.import_id=m.import_id AND NOT EXISTS(SELECT 1 FROM cart c WHERE c.key=p.key))) AS row FROM base m JOIN user_imports i ON i.id=m.import_id LEFT JOIN discovery_counts d ON d.content_source_id=i.content_source_id
 ) SELECT row||jsonb_build_object('outcome',find_project_outcome(row)) FROM augmented;
END $$;

CREATE OR REPLACE FUNCTION public.find_detail(p_user uuid,p_import uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp SET statement_timeout='25s' AS $$
DECLARE result jsonb; source uuid;
BEGIN
 SELECT item,(item->>'contentSourceId')::uuid INTO result,source FROM find_read_rows(p_user,ARRAY[p_import]);
 IF result IS NULL THEN RAISE EXCEPTION 'find_not_found' USING ERRCODE='P0002'; END IF;
 WITH cart AS MATERIALIZED (
  SELECT find_product_key(c.catalog_product_id,c.discovered_product_id) AS key,
   bool_or(c.removed_at IS NULL) AS saved,bool_or(c.removed_at IS NOT NULL) AS removed FROM cart_items c WHERE c.user_id=p_user GROUP BY 1
 ), saves AS MATERIALIZED (
  SELECT CASE WHEN s.place_id IS NOT NULL THEN 'p:'||s.place_id::text ELSE 'h:'||s.content_source_place_id::text END AS key,
   bool_or(s.removed_at IS NULL) AS saved,bool_or(s.removed_at IS NOT NULL) AS removed FROM user_place_saves s WHERE s.user_id=p_user GROUP BY 1
 )
 SELECT result||jsonb_build_object(
  'products',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'title',p.name,'imageUrl',p.image,'observation',p.evidence->'observation','listingActions',coalesce((SELECT jsonb_agg(jsonb_build_object('index',ordinality-1,'merchant',a->>'merchant','label',a->>'label','qualification',a->>'qualification')) FROM jsonb_array_elements(coalesce(p.evidence->'shoppingActions','[]')) WITH ORDINALITY AS actions(a,ordinality)),'[]'::jsonb),
   'privateFinding',p.catalog_product_id IS NULL AND p.discovered_product_id IS NULL AND p.evidence->>'discoveryEligible'='true',
   'privateSaved',EXISTS(SELECT 1 FROM private_product_findings f WHERE f.user_id=p_user AND f.source_product_id=p.id AND f.removed_at IS NULL),
   'discoverySeed',jsonb_build_object('brand',p.brand,'attributes',coalesce((SELECT jsonb_agg(jsonb_build_object('attribute',a->>'attribute','value',a->>'value','origin',a->>'origin'))
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p.evidence->'attributes')='array' THEN p.evidence->'attributes' ELSE '[]'::jsonb END) a
    WHERE a->>'attribute' IN ('brand','brandText') AND a->>'origin' IN ('source_text','observed')),'[]'::jsonb)),
   'catalogProductId',CASE WHEN p.catalog_product_id IS NOT NULL THEN coalesce(find_catalog_survivor(p.catalog_product_id),p.catalog_product_id) END,
   'discoveredProductId',p.discovered_product_id,'identityKey',CASE WHEN p.catalog_product_id IS NOT NULL OR p.discovered_product_id IS NOT NULL THEN find_product_key(p.catalog_product_id,p.discovered_product_id) END,
   'matchKind',CASE WHEN p.catalog_product_id IS NOT NULL OR p.discovered_product_id IS NOT NULL THEN 'exact' ELSE coalesce(p.match_assessment->>'kind','unable_to_identify') END,
   'saved',coalesce(c.saved,false),'removed',coalesce(c.removed,false) AND NOT coalesce(c.saved,false)) ORDER BY p.position,p.id)
   FROM content_source_products p LEFT JOIN cart c ON c.key=find_product_key(p.catalog_product_id,p.discovered_product_id)
   WHERE p.content_source_id=source),'[]'::jsonb),
  'places',coalesce((SELECT jsonb_agg(jsonb_build_object('id',h.id,'name',h.extracted_name,'placeId',h.place_id,
   'resolution',h.resolution_state,'locality',h.locality,'city',h.city,
   'saved',coalesce(s.saved,false),'removed',coalesce(s.removed,false) AND NOT coalesce(s.saved,false)) ORDER BY h.id)
   FROM content_source_places h LEFT JOIN saves s ON s.key=CASE WHEN h.place_id IS NOT NULL THEN 'p:'||h.place_id::text ELSE 'h:'||h.id::text END
   WHERE h.content_source_id=source AND h.retired_at IS NULL),'[]'::jsonb),
  'savedSuggestions',coalesce((SELECT jsonb_agg(jsonb_build_object('sourceProductId',r.source_product_id,'candidateKey',r.candidate_key,
   'identityKey',r.identity_key,'title',r.title,'imageUrl',r.image_url,'matchKind','similar',
   'saved',coalesce(c.saved,false),'removed',coalesce(c.removed,false) AND NOT coalesce(c.saved,false)) ORDER BY r.source_product_id,r.candidate_key)
   FROM find_selected_products(p_user,ARRAY[p_import]) r LEFT JOIN cart c ON c.key=r.identity_key WHERE r.identity_key IS NOT NULL),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;


CREATE TABLE public.product_search_responses (
 query text NOT NULL CHECK(length(query)<=2000),provider text NOT NULL,candidates jsonb NOT NULL CHECK(jsonb_typeof(candidates)='array'),
 expires_at timestamptz NOT NULL,PRIMARY KEY(query,provider)
);
CREATE INDEX ON public.product_search_responses(expires_at);
ALTER TABLE public.product_search_responses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_search_responses FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.product_search_responses TO service_role;
-- Keep the preceding release's Find marker intact during the rolling deploy.
CREATE FUNCTION public.product_observation_schema_version() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$SELECT 1$$;
REVOKE ALL ON FUNCTION public.product_observation_schema_version() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.product_observation_schema_version() TO service_role;
CREATE FUNCTION public.find_product_shopping_action(p_user uuid,p_import uuid,p_product uuid,p_index integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT jsonb_build_object('name',p.name,'brand',p.brand,'model',p.model,'observation',p.evidence->'observation','action',p.evidence->'shoppingActions'->p_index)
 FROM user_imports i JOIN content_source_products p ON p.content_source_id=i.content_source_id
 WHERE i.id=p_import AND i.user_id=p_user AND i.hidden_at IS NULL AND p.id=p_product AND p_index BETWEEN 0 AND 2;
$$;
REVOKE ALL ON FUNCTION public.find_product_shopping_action(uuid,uuid,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_product_shopping_action(uuid,uuid,uuid,integer) TO service_role;
CREATE FUNCTION public.private_finding_release_media() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 DELETE FROM product_media_references WHERE kind='preview' AND reference_id=OLD.id;
 RETURN OLD;
END $$;
CREATE TRIGGER private_finding_media_delete AFTER DELETE ON public.private_product_findings FOR EACH ROW EXECUTE FUNCTION public.private_finding_release_media();
REVOKE ALL ON FUNCTION public.private_finding_release_media() FROM PUBLIC,anon,authenticated;
COMMIT;
