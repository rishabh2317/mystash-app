BEGIN;
-- Private search reads the same source rows as browse. No per-owner text copies.
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_temp;

CREATE FUNCTION public.stash_search_norm(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT trim(regexp_replace(regexp_replace(translate(lower(normalize(coalesce(t,''),NFKC)), 'áàâäãåéèêëíìîïóòôöõúùûüçñ', 'aaaaaaeeeeiiiiooooouuuucn'),
   '([0-9]) +((?:kg|mg|ml|cm|mm|gb|tb|hz|g|l))\y','\1\2','g'), '[[:space:]]+', ' ', 'g'))
$$;
CREATE FUNCTION public.stash_search_terms(title text, brand text, model text, extra text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT public.stash_search_norm(coalesce(title,'')||' '||coalesce(brand,'')||' '||coalesce(model,'')||' '||
 regexp_replace(coalesce(model,''),'[^[:alnum:]]','','g')||' '||coalesce(extra,''))
$$;
CREATE FUNCTION public.stash_observation_terms(j jsonb) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT coalesce(j->>'visibleName','')||' '||coalesce(j->>'productLine','')||' '||coalesce(j->>'productType','')||' '||coalesce(j->>'subcategory','')||' '||
 coalesce((SELECT string_agg(a->>'value',' ') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(j->'attributes')='array' THEN j->'attributes' ELSE '[]' END) a),'')||' '||
 coalesce((SELECT string_agg((a->>'value')||' '||regexp_replace(a->>'value','[^[:alnum:]]','','g'),' ') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(j->'identifiers')='array' THEN j->'identifiers' ELSE '[]' END) a),'')
$$;

-- Use only saved identity facts. Provider payloads, captions and URLs are excluded.
CREATE FUNCTION public.stash_search_product_terms(title text, brand text, model text, category text, metadata jsonb)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT public.stash_search_terms(title,brand,model,coalesce(category,'')||' '||
 coalesce(metadata->>'gtin','')||' '||coalesce(metadata->>'mpn','')||' '||coalesce(metadata->>'sku','')||' '||
 regexp_replace(coalesce(metadata->>'mpn',''),'[^[:alnum:]]','','g')||' '||
 regexp_replace(coalesce(metadata->>'sku',''),'[^[:alnum:]]','','g')||' '||coalesce(metadata->>'packSize','')||' '||coalesce(metadata->>'variantContext','')||' '||
 coalesce(metadata#>>'{specifications,Pack Size}','')||' '||coalesce(metadata#>>'{specifications,Quantity}',''))
$$;

CREATE FUNCTION public.stash_search_identifiers(parts text[]) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT coalesce(array_agg(key),'{}') FROM (
   SELECT regexp_replace(lower(value),'[^[:alnum:]]','','g') AS key FROM unnest(parts) AS value
 ) normalized WHERE key<>''
$$;
CREATE FUNCTION public.stash_finding_identifiers(j jsonb) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT public.stash_search_identifiers(ARRAY[j->>'productLine'] || ARRAY(
   SELECT i->>'value' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(j->'identifiers')='array'
     THEN j->'identifiers' ELSE '[]' END) i))
$$;
CREATE VIEW public.stash_search_product_sources AS
 SELECT 'catalog'::text origin,id,name,model,category,public.stash_search_identifiers(ARRAY[model,metadata->>'gtin',metadata->>'mpn',metadata->>'sku']) identifiers,public.stash_search_product_terms(name,brand,model,category,metadata) terms FROM public.catalog_products
 UNION ALL SELECT 'discovered',id,name,model,category,public.stash_search_identifiers(ARRAY[model,metadata->>'gtin',metadata->>'mpn',metadata->>'sku']) identifiers,public.stash_search_product_terms(name,brand,model,category,metadata) FROM public.discovered_products;
REVOKE ALL ON public.stash_search_product_sources FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.stash_place_revision_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE owners uuid[];
BEGIN
 IF TG_TABLE_NAME IN ('user_place_saves','user_place_save_sources') THEN
   IF TG_OP='DELETE' THEN owners:=ARRAY[OLD.user_id];
   ELSIF TG_OP='INSERT' THEN owners:=ARRAY[NEW.user_id];
   ELSE owners:=ARRAY[OLD.user_id,NEW.user_id]; END IF;
 ELSIF TG_TABLE_NAME='places' THEN
   SELECT array_agg(DISTINCT user_id) INTO owners FROM user_place_saves WHERE place_id=NEW.id AND removed_at IS NULL;
 ELSE
   SELECT array_agg(DISTINCT user_id) INTO owners FROM (
     SELECT user_id FROM user_place_saves WHERE content_source_place_id=NEW.id AND removed_at IS NULL
     UNION SELECT l.user_id FROM user_place_save_sources l JOIN user_place_saves s
       ON s.id=l.save_id AND s.user_id=l.user_id WHERE l.content_source_place_id=NEW.id AND s.removed_at IS NULL
   ) active_owners;
 END IF;
 INSERT INTO stash_place_revisions AS r(user_id,revision)
 SELECT id,1 FROM auth.users WHERE id=ANY(owners) ORDER BY id
 ON CONFLICT(user_id) DO UPDATE SET revision=r.revision+1;
 RETURN NULL;
END $$;

CREATE TABLE public.stash_product_search_revisions(owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, revision bigint NOT NULL);
ALTER TABLE public.stash_product_search_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stash_product_search_revisions FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.stash_search_revision_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE owners uuid[];
BEGIN
 IF TG_TABLE_NAME IN ('cart_items','private_product_findings') THEN
   IF TG_OP='DELETE' THEN owners:=ARRAY[OLD.user_id];
   ELSIF TG_OP='INSERT' THEN owners:=ARRAY[NEW.user_id]; ELSE owners:=ARRAY[OLD.user_id,NEW.user_id]; END IF;
 ELSIF TG_TABLE_NAME='discovered_products' THEN
   SELECT array_agg(DISTINCT user_id) INTO owners FROM cart_items WHERE discovered_product_id=NEW.id AND removed_at IS NULL;
 ELSE
   WITH RECURSIVE affected(id) AS (SELECT NEW.id UNION SELECT p.id FROM catalog_products p JOIN affected a ON p.merged_into_id=a.id WHERE p.status='MERGED')
   SELECT array_agg(DISTINCT c.user_id) INTO owners FROM cart_items c JOIN affected a ON c.catalog_product_id=a.id WHERE c.removed_at IS NULL;
 END IF;
 INSERT INTO stash_product_search_revisions AS r SELECT id,1 FROM auth.users WHERE id=ANY(owners) ORDER BY id
 ON CONFLICT(owner_id) DO UPDATE SET revision=r.revision+1;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.stash_search_revision_change() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER stash_search_cart_revision AFTER INSERT OR DELETE OR UPDATE OF user_id,catalog_product_id,discovered_product_id,added_at,removed_at ON public.cart_items FOR EACH ROW EXECUTE FUNCTION public.stash_search_revision_change();
CREATE TRIGGER stash_search_finding_revision AFTER INSERT OR DELETE OR UPDATE OF user_id,snapshot,source_product_id,saved_at,removed_at ON public.private_product_findings FOR EACH ROW EXECUTE FUNCTION public.stash_search_revision_change();
CREATE TRIGGER stash_search_catalog_revision AFTER UPDATE OF name,brand,model,metadata,category,status,merged_into_id ON public.catalog_products FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION public.stash_search_revision_change();
CREATE TRIGGER stash_search_discovered_revision AFTER UPDATE OF name,brand,model,metadata,category ON public.discovered_products FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION public.stash_search_revision_change();

CREATE FUNCTION public.stash_search_revision(p_user uuid,p_tab text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT CASE WHEN p_tab='places' THEN stash_place_revision(p_user) ELSE coalesce((SELECT revision FROM stash_product_search_revisions WHERE owner_id=p_user),0)::text END
 FROM users WHERE id=p_user AND deleted_at IS NULL AND account_status<>'DELETED'
$$;
REVOKE ALL ON FUNCTION public.stash_search_revision(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.stash_search_revision(uuid,text) TO service_role;

CREATE FUNCTION public.stash_search_score(title text,identifier text,terms text,q text,words tsquery,expanded tsquery)
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path=public,extensions,pg_temp AS $$
 SELECT CASE WHEN title=q OR (q ~ '[0-9]' AND identifier<>'' AND regexp_replace(lower(identifier),'[^[:alnum:]]','','g')=regexp_replace(q,'[^[:alnum:]]','','g')) THEN 60000
 WHEN starts_with(title,q) THEN 50000 WHEN strpos(terms,q)>0 THEN 40000
 WHEN to_tsvector('simple',terms) @@ words THEN 30000
 WHEN to_tsvector('simple',terms) @@ expanded THEN 20000 ELSE 10000 END
 + CASE WHEN starts_with(title,q) THEN 0 ELSE round(900*ts_rank_cd(to_tsvector('simple',terms),words,32)+900*word_similarity(q,terms))::integer END
$$;
-- ^@ uses the SP-GiST text prefix strategy. Common names can qualify without constructing a vector.
CREATE INDEX stash_search_catalog_ids ON public.catalog_products USING gin (public.stash_search_identifiers(ARRAY[model,metadata->>'gtin',metadata->>'mpn',metadata->>'sku']));
CREATE INDEX stash_search_discovered_ids ON public.discovered_products USING gin (public.stash_search_identifiers(ARRAY[model,metadata->>'gtin',metadata->>'mpn',metadata->>'sku']));
CREATE INDEX stash_search_finding_ids ON public.private_product_findings USING gin (stash_finding_identifiers(snapshot->'observation')) WHERE removed_at IS NULL;
CREATE INDEX stash_search_catalog_prefix ON public.catalog_products USING spgist (stash_search_norm(name));
CREATE INDEX stash_search_discovered_prefix ON public.discovered_products USING spgist (stash_search_norm(name));
CREATE INDEX stash_search_finding_prefix ON public.private_product_findings USING spgist (stash_search_norm(snapshot->>'title')) WHERE removed_at IS NULL;
CREATE INDEX stash_search_place_prefix ON public.places USING spgist (stash_search_norm(name));
CREATE INDEX stash_search_lead_prefix ON public.content_source_places USING spgist (stash_search_norm(extracted_name)) WHERE retired_at IS NULL;
CREATE INDEX stash_search_catalog_products_fts ON public.catalog_products USING gin (to_tsvector('simple', stash_search_product_terms(name,brand,model,category,metadata)));
CREATE INDEX stash_search_catalog_products_trgm ON public.catalog_products USING gin (stash_search_product_terms(name,brand,model,category,metadata) gin_trgm_ops);
CREATE INDEX stash_search_discovered_products_fts ON public.discovered_products USING gin (to_tsvector('simple', stash_search_product_terms(name,brand,model,category,metadata)));
CREATE INDEX stash_search_discovered_products_trgm ON public.discovered_products USING gin (stash_search_product_terms(name,brand,model,category,metadata) gin_trgm_ops);
CREATE INDEX stash_search_private_product_findings_fts ON public.private_product_findings USING gin (to_tsvector('simple', stash_search_terms(snapshot->>'title',snapshot->>'brand',snapshot#>>'{observation,productLine}',stash_observation_terms(snapshot->'observation')))) WHERE removed_at IS NULL;
CREATE INDEX stash_search_private_product_findings_trgm ON public.private_product_findings USING gin (stash_search_terms(snapshot->>'title',snapshot->>'brand',snapshot#>>'{observation,productLine}',stash_observation_terms(snapshot->'observation')) gin_trgm_ops) WHERE removed_at IS NULL;
CREATE INDEX stash_search_places_fts ON public.places USING gin (to_tsvector('simple', stash_search_terms(name,category,locality,coalesce(city,'')||' '||coalesce(region,'')||' '||coalesce(country,'')||' '||coalesce(formatted_address,''))));
CREATE INDEX stash_search_places_trgm ON public.places USING gin (stash_search_terms(name,category,locality,coalesce(city,'')||' '||coalesce(region,'')||' '||coalesce(country,'')||' '||coalesce(formatted_address,'')) gin_trgm_ops);
CREATE INDEX stash_search_content_source_places_fts ON public.content_source_places USING gin (to_tsvector('simple', stash_search_terms(extracted_name,category,locality,coalesce(city,'')||' '||coalesce(region,'')||' '||coalesce(country,'')||' '||coalesce(mentioned_address,''))));
CREATE INDEX stash_search_content_source_places_trgm ON public.content_source_places USING gin (stash_search_terms(extracted_name,category,locality,coalesce(city,'')||' '||coalesce(region,'')||' '||coalesce(country,'')||' '||coalesce(mentioned_address,'')) gin_trgm_ops);

CREATE INDEX stash_search_group_head ON public.stash_place_facet_cards(owner_id,head);
CREATE INDEX stash_search_secondary_members ON public.stash_place_facet_cards(owner_id)
 WHERE jsonb_array_length(entry->'members')>1;

CREATE FUNCTION public.stash_search_candidates(p_user uuid,p_tab text,p_q text,p_corrected text,p_expansion text[],p_category text,p_categories jsonb,p_revision text,p_after jsonb,p_titles_only boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,extensions,pg_temp SET plan_cache_mode=force_custom_plan SET pg_trgm.word_similarity_threshold=0.45 AS $$
DECLARE id_key text:=regexp_replace(lower(p_q),'[^[:alnum:]]','','g'); lookup tsquery; fuzzy boolean; prefix tsquery; rev text; q text:=stash_search_norm(p_q); words tsquery; expanded tsquery; result jsonb;
BEGIN
 rev:=stash_search_revision(p_user,p_tab);
 IF rev IS NULL THEN RAISE EXCEPTION 'Account unavailable' USING ERRCODE='42501'; END IF;
 IF p_revision IS NOT NULL AND rev<>p_revision THEN RETURN jsonb_build_object('stale',true); END IF;
 IF p_tab NOT IN ('products','places') OR length(q) NOT BETWEEN 1 AND 160 THEN RAISE EXCEPTION 'Invalid query'; END IF;
 -- Never fuzzy-match a number or model code. Add a prefix only to the last text token.
 fuzzy := length(q)>=3 AND q !~ '[0-9]';
 SELECT string_agg(quote_literal(m[1])||CASE WHEN i=last_i AND m[1] !~ '^[0-9]+$' THEN ':*' ELSE '' END,' & ')::tsquery
 INTO prefix FROM (SELECT m,i,max(i) over() last_i FROM regexp_matches(q,'([[:alnum:]]+)','g') WITH ORDINALITY t(m,i)) tokens;
 words:=plainto_tsquery('simple',q);
 IF p_tab='places' AND q ~ ' [ ]*(in|near|at) ' THEN
   lookup:=plainto_tsquery('simple',regexp_replace(q,' (in|near|at) ',' ','g'));
 ELSE lookup:=words; END IF;
 -- Only replace a query word with its own synonyms; retain the other required words.
 SELECT string_agg('('||x::text||')',' & ')::tsquery INTO expanded FROM (
   SELECT string_agg(plainto_tsquery('simple',alias)::text,' | ')::tsquery AS x
   FROM unnest(p_expansion) WITH ORDINALITY e(term,i), lateral unnest(string_to_array(term,'|')) alias
   WHERE numnode(plainto_tsquery('simple',alias))>0 GROUP BY i) g;
 lookup:=lookup || plainto_tsquery('simple',stash_search_norm(p_corrected)) || coalesce(expanded,words) || coalesce(prefix,words);
 IF q ~ '^[[:alnum:]]+[/-][[:alnum:]/-]+$' AND q ~ '[0-9]' THEN
   lookup:=lookup || plainto_tsquery('simple',regexp_replace(q,'[^[:alnum:]]','','g'));
 END IF;
 IF p_tab='products' THEN
 WITH owned AS MATERIALIZED (
   SELECT c.id,c.added_at,CASE WHEN c.catalog_product_id IS NULL THEN 'discovered' ELSE 'catalog' END AS origin,
     CASE WHEN c.catalog_product_id IS NULL THEN c.discovered_product_id WHEN original.status='MERGED' THEN find_catalog_survivor(original.id) ELSE c.catalog_product_id END AS source_id
   FROM cart_items c LEFT JOIN catalog_products original ON original.id=c.catalog_product_id
   WHERE c.user_id=p_user AND c.removed_at IS NULL
 ), exact_sources AS MATERIALIZED (
   SELECT origin,id FROM stash_search_product_sources WHERE id_key<>'' AND identifiers @> ARRAY[id_key]
 ), exact_findings AS MATERIALIZED (
   SELECT source_product_id FROM private_product_findings WHERE user_id=p_user AND removed_at IS NULL
   AND id_key<>'' AND stash_finding_identifiers(snapshot->'observation') @> ARRAY[id_key]
 ), sources AS (
   SELECT s.origin,s.id,s.name,s.model,s.category,true exact_id,NULL::text terms
   FROM exact_sources e JOIN stash_search_product_sources s USING(origin,id)
   UNION ALL
   SELECT origin,id,name,model,category,false,CASE WHEN NOT p_titles_only THEN terms END
   FROM stash_search_product_sources WHERE (origin,id) NOT IN (SELECT origin,id FROM exact_sources)
   AND ((q !~ '[0-9]$' AND CASE WHEN p_titles_only AND lower(name) ^@ q THEN true ELSE stash_search_norm(name) ^@ q END)
     OR (NOT p_titles_only AND (to_tsvector('simple',terms) @@ lookup OR (fuzzy AND terms %> q))))
 ), memberships AS (
   SELECT c.id,c.added_at stamp,'cart'::text kind,s.name,s.model,s.exact_id,s.terms FROM owned c JOIN sources s ON s.id=c.source_id AND s.origin=c.origin
   WHERE p_categories IS NULL OR (p_categories->s.origin) ? coalesce(s.category,'')
   UNION ALL SELECT f.source_product_id,f.saved_at,'finding',f.snapshot->>'title',NULL,true,NULL
   FROM exact_findings e JOIN private_product_findings f USING(source_product_id)
   WHERE f.user_id=p_user AND f.removed_at IS NULL AND (p_categories IS NULL OR (p_categories->'finding') ? coalesce(f.snapshot#>>'{observation,productType}',''))
   UNION ALL SELECT f.source_product_id,f.saved_at,'finding',f.snapshot->>'title',f.snapshot#>>'{observation,productLine}',false,terms
   FROM private_product_findings f CROSS JOIN LATERAL (SELECT stash_search_terms(snapshot->>'title',snapshot->>'brand',snapshot#>>'{observation,productLine}',stash_observation_terms(snapshot->'observation')) AS terms) t
   WHERE f.user_id=p_user AND f.removed_at IS NULL AND (p_categories IS NULL OR (p_categories->'finding') ? coalesce(f.snapshot#>>'{observation,productType}',''))
   AND f.source_product_id NOT IN (SELECT source_product_id FROM exact_findings)
   AND ((q !~ '[0-9]$' AND stash_search_norm(f.snapshot->>'title') ^@ q) OR (NOT p_titles_only AND (to_tsvector('simple',terms) @@ lookup OR (fuzzy AND terms %> q))))
 ), scored AS MATERIALIZED (
   SELECT id::text id,stamp,kind,CASE WHEN exact_id THEN 65000
     WHEN lower(name)=q THEN 60000 WHEN starts_with(lower(name),q) THEN 50000
     ELSE stash_search_score(stash_search_norm(name),model,terms,q,words,expanded) END score FROM memberships
 ), page AS (SELECT * FROM scored WHERE p_after IS NULL OR (score,stamp,id,kind)<((p_after->>'score')::int,(p_after->>'stamp')::timestamptz,p_after->>'id',p_after->>'kind') ORDER BY score DESC,stamp DESC,id DESC,kind DESC LIMIT 25)
 SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY score DESC,stamp DESC,id DESC,kind DESC),'[]') INTO result FROM page;
 ELSE
 IF NOT EXISTS(SELECT 1 FROM stash_place_facet_headers WHERE owner_id=p_user AND revision=rev) THEN RETURN jsonb_build_object('needsGroups',true); END IF;
 WITH place_text AS (
 SELECT id, name, stash_search_terms(name,category,locality,coalesce(city,'')||' '||coalesce(region,'')||' '||coalesce(country,'')||' '||coalesce(formatted_address,'')) AS terms FROM places
 ), lead_text AS (
 SELECT id, extracted_name AS name, stash_search_terms(extracted_name,category,locality,coalesce(city,'')||' '||coalesce(region,'')||' '||coalesce(country,'')||' '||coalesce(mentioned_address,'')) AS terms FROM content_source_places WHERE retired_at IS NULL
 ), matches AS NOT MATERIALIZED (
 SELECT id,'place' kind,CASE WHEN lower(name)=q THEN 60000 WHEN starts_with(lower(name),q) THEN 50000 ELSE stash_search_score(stash_search_norm(name),'',terms,q,words,expanded) END score FROM place_text WHERE (q !~ '[0-9]$' AND CASE WHEN p_titles_only AND lower(name) ^@ q THEN true ELSE stash_search_norm(name) ^@ q END) OR (NOT p_titles_only AND (to_tsvector('simple',terms) @@ lookup OR (fuzzy AND terms %> q)))
 UNION ALL SELECT id,'lead',CASE WHEN lower(name)=q THEN 60000 WHEN starts_with(lower(name),q) THEN 50000 ELSE stash_search_score(stash_search_norm(name),'',terms,q,words,expanded) END FROM lead_text WHERE (q !~ '[0-9]$' AND CASE WHEN p_titles_only AND lower(name) ^@ q THEN true ELSE stash_search_norm(name) ^@ q END) OR (NOT p_titles_only AND (to_tsvector('simple',terms) @@ lookup OR (fuzzy AND terms %> q)))
 ), members AS MATERIALIZED (
 SELECT s.id,m.score FROM matches m JOIN user_place_saves s ON s.place_id=m.id
 WHERE m.kind='place' AND s.user_id=p_user AND s.removed_at IS NULL
 UNION ALL SELECT s.id,m.score FROM matches m JOIN user_place_saves s ON s.content_source_place_id=m.id
 WHERE m.kind='lead' AND s.user_id=p_user AND s.removed_at IS NULL
 UNION ALL SELECT l.save_id,m.score FROM matches m JOIN user_place_save_sources l ON l.content_source_place_id=m.id AND m.kind='lead'
 JOIN user_place_saves s ON s.id=l.save_id AND s.user_id=l.user_id AND s.removed_at IS NULL WHERE l.user_id=p_user
 ), matched_cards AS (
 -- Every group has an indexed head. Only multi-save groups need secondary-member lookups.
 SELECT c.head,c.category,m.score FROM members m JOIN stash_place_facet_cards c ON c.head=m.id::text
 WHERE c.owner_id=p_user AND (p_category IS NULL OR c.category=p_category)
 UNION ALL
 SELECT c.head,c.category,m.score FROM stash_place_facet_cards c CROSS JOIN LATERAL jsonb_array_elements_text(c.entry->'members') v(id)
 JOIN members m ON m.id=v.id::uuid WHERE c.owner_id=p_user AND (p_category IS NULL OR c.category=p_category)
 AND jsonb_array_length(c.entry->'members')>1 AND v.id<>c.head
 ), best AS (
 SELECT head,category,max(score) score FROM matched_cards GROUP BY head,category
 ), scored AS (
 SELECT c.head id,(c.entry->>'addedAt')::timestamptz stamp,'place'::text kind,c.entry card,b.score
 FROM best b JOIN stash_place_facet_cards c ON c.owner_id=p_user AND c.category=b.category AND c.head=b.head
 ), page AS (SELECT * FROM scored WHERE p_after IS NULL OR (score,stamp,id,kind)<((p_after->>'score')::int,(p_after->>'stamp')::timestamptz,p_after->>'id',p_after->>'kind') ORDER BY score DESC,stamp DESC,id DESC,kind DESC LIMIT 25)
 SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY score DESC,stamp DESC,id DESC,kind DESC),'[]') INTO result FROM page;
 END IF;
 RETURN jsonb_build_object('revision',rev,'rows',result);
END $$;
REVOKE ALL ON FUNCTION public.stash_search_candidates(uuid,text,text,text,text[],text,jsonb,text,jsonb,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.stash_search_page(p_user uuid,p_tab text,p_q text,p_corrected text,p_expansion text[],p_category text,p_categories jsonb,p_revision text,p_after jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE page jsonb;
BEGIN
 -- For alphabetic queries exact identifiers, titles and title prefixes outrank other lexical evidence.
 -- Seek that tier first. A partially filled page falls through to the full ranking.
 IF p_q ~ '^[a-z]+$' AND (p_after IS NULL OR (p_after->>'score')::int>=50000) THEN
   page:=stash_search_candidates(p_user,p_tab,p_q,p_corrected,p_expansion,p_category,p_categories,p_revision,p_after,true);
   IF page ? 'stale' OR page ? 'needsGroups' OR jsonb_array_length(page->'rows')=25 THEN RETURN page; END IF;
 END IF;
 RETURN stash_search_candidates(p_user,p_tab,p_q,p_corrected,p_expansion,p_category,p_categories,p_revision,p_after,false);
END $$;
REVOKE ALL ON FUNCTION public.stash_search_page(uuid,text,text,text,text[],text,jsonb,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.stash_search_page(uuid,text,text,text,text[],text,jsonb,text,jsonb) TO service_role;
COMMIT;
