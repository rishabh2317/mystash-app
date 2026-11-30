-- A replacement extraction creates new source product IDs. Cascades revoke its old actions.
CREATE TABLE public.find_offer_decisions (
  product_id uuid NOT NULL REFERENCES public.content_source_products(id) ON DELETE CASCADE,
  country text NOT NULL CHECK(country ~ '^[A-Z]{2}$'),
  policy integer NOT NULL CHECK(policy = 1),
  expectation jsonb NOT NULL,
  actions jsonb NOT NULL CHECK(jsonb_typeof(actions)='array' AND jsonb_array_length(actions)<=3),
  status text NOT NULL CHECK(status IN ('ready','pending','exhausted')),
  reason text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  due_at timestamptz NOT NULL DEFAULT now() + interval '30 seconds',
  lease uuid,
  PRIMARY KEY(product_id,country,policy)
);
ALTER TABLE public.find_offer_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.find_offer_decisions FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.find_commit_offers(p_product uuid,p_decision jsonb,p_lease uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM public.import_work_assert();
  IF p_lease IS NULL THEN
    INSERT INTO find_offer_decisions(product_id,country,policy,expectation,actions,status,reason)
    VALUES(p_product,p_decision->>'country',(p_decision->>'policy')::int,p_decision->'expectation',
      p_decision->'actions',p_decision->>'status',p_decision->>'reason')
    ON CONFLICT(product_id,country,policy) DO UPDATE SET
      actions=excluded.actions, expectation=excluded.expectation,status=excluded.status,reason=excluded.reason,lease=NULL
      WHERE excluded.status='ready' OR find_offer_decisions.status='exhausted';
  ELSE
    UPDATE find_offer_decisions SET actions=p_decision->'actions', expectation=p_decision->'expectation',
      status=CASE WHEN p_decision->>'status'='pending' AND attempts>=2 THEN 'exhausted' ELSE p_decision->>'status' END,
      reason=p_decision->>'reason',lease=NULL,due_at=now()+interval '2 minutes'
    WHERE product_id=p_product AND country=p_decision->>'country' AND policy=(p_decision->>'policy')::int AND lease=p_lease AND due_at>clock_timestamp()
      AND EXISTS(SELECT 1 FROM content_source_products p JOIN user_imports i ON i.content_source_id=p.content_source_id
                 WHERE p.id=p_product AND i.hidden_at IS NULL);
  END IF;
END $$;

CREATE FUNCTION public.find_claim_offer_retry() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE chosen find_offer_decisions; source uuid;
BEGIN
  UPDATE find_offer_decisions SET status='exhausted',reason='retry_limit',lease=NULL
    WHERE status='pending' AND attempts>=2 AND due_at<=now();
  SELECT d.* INTO chosen FROM find_offer_decisions d
    WHERE d.status='pending' AND d.attempts<2 AND d.due_at<=now() AND EXISTS (
      SELECT 1 FROM content_source_products p JOIN user_imports i ON i.content_source_id=p.content_source_id
      WHERE p.id=d.product_id AND i.hidden_at IS NULL)
    ORDER BY d.due_at LIMIT 1 FOR UPDATE OF d SKIP LOCKED;
  IF chosen.product_id IS NULL THEN RETURN NULL; END IF;
  SELECT content_source_id INTO source FROM content_source_products WHERE id=chosen.product_id;
  UPDATE find_offer_decisions SET lease=gen_random_uuid(),attempts=attempts+1,due_at=now()+interval '3 minutes'
    WHERE product_id=chosen.product_id AND country=chosen.country AND policy=chosen.policy RETURNING * INTO chosen;
  RETURN jsonb_build_object('sourceId',source,'productId',chosen.product_id,'country',chosen.country,'lease',chosen.lease);
END $$;
CREATE INDEX find_offer_pending ON public.find_offer_decisions(due_at) WHERE status='pending';

DROP FUNCTION public.find_product_shopping_action(uuid,uuid,uuid,integer);
CREATE FUNCTION public.find_product_shopping_action(p_user uuid,p_import uuid,p_product uuid,p_id text,p_country text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT jsonb_build_object('url',a->>'url') FROM user_imports i
  JOIN content_source_products p ON p.content_source_id=i.content_source_id
  JOIN find_offer_decisions d ON d.product_id=p.id CROSS JOIN LATERAL jsonb_array_elements(d.actions) a
  WHERE i.id=p_import AND i.user_id=p_user AND i.hidden_at IS NULL AND p.id=p_product
    AND d.country=p_country AND d.policy=1 AND a->>'id'=p_id AND (a->>'expiresAt')::timestamptz>now()
$$;
REVOKE ALL ON FUNCTION public.find_commit_offers(uuid,jsonb,uuid),public.find_claim_offer_retry(),
 public.find_product_shopping_action(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_commit_offers(uuid,jsonb,uuid),public.find_claim_offer_retry(),
 public.find_product_shopping_action(uuid,uuid,uuid,text,text) TO service_role;
CREATE OR REPLACE FUNCTION public.product_observation_schema_version() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT 2 $$;

CREATE FUNCTION public.find_action_summaries(p_product uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT coalesce((
    SELECT jsonb_agg(jsonb_build_object('id',a->>'id','merchant',a->>'merchant','label',a->>'label',
      'qualification',a->>'qualification','variant',a->'evidence'->'variant','offerId',a->>'offerId','country',d.country) ORDER BY d.country,n)
    FROM find_offer_decisions d CROSS JOIN LATERAL jsonb_array_elements(d.actions) WITH ORDINALITY AS entries(a,n)
    WHERE d.product_id=p_product AND d.policy=1 AND (a->>'expiresAt')::timestamptz>now()),'[]'::jsonb) $$;
CREATE FUNCTION public.find_bound_actions(p_user uuid,p_import uuid,p_identity uuid,p_country text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT coalesce(jsonb_agg(a || jsonb_build_object('productId',p.id)),'[]'::jsonb)
  FROM user_imports i JOIN content_source_products p ON p.content_source_id=i.content_source_id
  CROSS JOIN LATERAL jsonb_array_elements(find_action_summaries(p.id)) a
  WHERE i.id=p_import AND i.user_id=p_user AND i.hidden_at IS NULL AND a->>'country'=p_country
    AND (p.catalog_product_id=p_identity OR p.discovered_product_id=p_identity
      OR (p.catalog_product_id IS NOT NULL AND find_catalog_survivor(p.catalog_product_id)=p_identity))
$$;
REVOKE ALL ON FUNCTION public.find_action_summaries(uuid),public.find_bound_actions(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_bound_actions(uuid,uuid,uuid,text) TO service_role;
-- A market change or expired evidence schedules offer-only work once.
CREATE FUNCTION public.find_request_market(p_user uuid,p_import uuid,p_country text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  INSERT INTO find_offer_decisions(product_id,country,policy,expectation,actions,status,reason)
  SELECT DISTINCT ON (p.id) p.id,p_country,d.policy,d.expectation,'[]'::jsonb,'pending','market_refresh'
  FROM user_imports i JOIN content_source_products p ON p.content_source_id=i.content_source_id
  JOIN find_offer_decisions d ON d.product_id=p.id AND d.policy=1
  WHERE i.id=p_import AND i.user_id=p_user AND i.hidden_at IS NULL
  ORDER BY p.id,(d.country=p_country) DESC
  ON CONFLICT(product_id,country,policy) DO UPDATE SET
    status='pending',actions='[]'::jsonb,reason='expired',attempts=0,lease=NULL,due_at=now()
  WHERE find_offer_decisions.status='ready' AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(find_offer_decisions.actions) a WHERE (a->>'expiresAt')::timestamptz>now());
END $$;
REVOKE ALL ON FUNCTION public.find_request_market(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_request_market(uuid,uuid,text) TO service_role;

CREATE FUNCTION public.find_saved_merchant_action(p_user uuid,p_product uuid,p_country text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT jsonb_build_object('url',a->>'url') FROM private_product_findings f
  JOIN users u ON u.id=f.user_id JOIN find_offer_decisions d ON d.product_id=f.source_product_id
  CROSS JOIN LATERAL jsonb_array_elements(d.actions) WITH ORDINALITY AS entries(a,n)
  WHERE f.user_id=p_user AND f.source_product_id=p_product AND f.removed_at IS NULL
    AND u.deleted_at IS NULL AND u.account_status<>'DELETED' AND d.country=p_country AND d.policy=1
    AND (a->>'expiresAt')::timestamptz>now() ORDER BY n LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.find_saved_merchant_action(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_saved_merchant_action(uuid,uuid,text) TO service_role;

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
  'products',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'title',p.name,'imageUrl',p.image,'observation',p.evidence->'observation','listingActions',public.find_action_summaries(p.id),
   'offerMarkets', coalesce((SELECT jsonb_object_agg(d.country,
     CASE WHEN d.status='ready' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d.actions) a
       WHERE (a->>'expiresAt')::timestamptz>now()) THEN 'expired' ELSE d.status END)
     FROM find_offer_decisions d WHERE d.product_id=p.id),'{}'::jsonb),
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
