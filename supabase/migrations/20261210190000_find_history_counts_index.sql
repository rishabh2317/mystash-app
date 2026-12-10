BEGIN;
-- Resolve a repeated catalog or discovered-product identity once per batch.
CREATE OR REPLACE FUNCTION public.find_membership_facts(p_user uuid,p_imports uuid[]) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH base AS MATERIALIZED (SELECT * FROM find_place_membership_reports(p_user,p_imports)),
 owned AS MATERIALIZED (
   SELECT i.id,i.content_source_id FROM user_imports i JOIN base m ON m.import_id=i.id WHERE i.user_id=p_user
 ), selected AS MATERIALIZED (
   SELECT * FROM find_selected_products(p_user,p_imports) WHERE identity_key IS NOT NULL
 ), selected_json AS (
   SELECT import_id,jsonb_agg(DISTINCT jsonb_build_object('productId',substring(identity_key FROM 3),'title',title,'imageUrl',image_url)) AS items
   FROM selected GROUP BY import_id
 ), discovery AS (
   SELECT p.content_source_id,count(*) AS total FROM content_source_products p
   WHERE p.content_source_id IN (SELECT content_source_id FROM owned)
     AND p.catalog_product_id IS NULL AND p.discovered_product_id IS NULL AND p.evidence->'discoveryEligible'='true'::jsonb
   GROUP BY p.content_source_id
 ), raw AS MATERIALIZED (
   SELECT o.id import_id,p.catalog_product_id,p.discovered_product_id,
     p.evidence->>'refinedFinding' IS DISTINCT FROM 'true' AS cart_owned
   FROM owned o JOIN content_source_products p ON p.content_source_id=o.content_source_id
   WHERE p.catalog_product_id IS NOT NULL OR p.discovered_product_id IS NOT NULL
 ), cart_input AS MATERIALIZED (
   SELECT catalog_product_id,discovered_product_id,removed_at FROM cart_items WHERE user_id=p_user
 ), identities AS MATERIALIZED (
   SELECT r.catalog_product_id,r.discovered_product_id,CASE
     WHEN c.status='MERGED' THEN find_product_key(r.catalog_product_id,r.discovered_product_id)
     WHEN coalesce(r.catalog_product_id,d.catalog_product_id) IS NOT NULL THEN 'c:'||coalesce(r.catalog_product_id,d.catalog_product_id)::text
     ELSE 'd:'||r.discovered_product_id::text END AS key
   FROM (SELECT catalog_product_id,discovered_product_id FROM raw
         UNION SELECT catalog_product_id,discovered_product_id FROM cart_input) r
   LEFT JOIN discovered_products d ON d.id=r.discovered_product_id
   LEFT JOIN catalog_products c ON c.id=coalesce(r.catalog_product_id,d.catalog_product_id)
 ), resolved AS (
   SELECT r.import_id,k.key,r.cart_owned FROM raw r JOIN identities k
     ON coalesce(r.catalog_product_id,r.discovered_product_id)=coalesce(k.catalog_product_id,k.discovered_product_id)
     AND r.catalog_product_id IS NOT DISTINCT FROM k.catalog_product_id
     AND r.discovered_product_id IS NOT DISTINCT FROM k.discovered_product_id
 ), products AS (
   SELECT * FROM resolved UNION SELECT import_id,identity_key,true FROM selected
 ), cart AS (
   SELECT k.key,bool_or(c.removed_at IS NULL) AS saved FROM cart_input c JOIN identities k
     ON coalesce(c.catalog_product_id,c.discovered_product_id)=coalesce(k.catalog_product_id,k.discovered_product_id)
     AND c.catalog_product_id IS NOT DISTINCT FROM k.catalog_product_id
     AND c.discovered_product_id IS NOT DISTINCT FROM k.discovered_product_id GROUP BY k.key
 ), product_counts AS (
   SELECT p.import_id,count(DISTINCT p.key) AS found,count(*) FILTER(WHERE p.cart_owned AND c.saved) AS saved,
     count(*) FILTER(WHERE p.cart_owned AND c.key IS NULL) AS missing
   FROM products p LEFT JOIN cart c USING(key) GROUP BY p.import_id
 ), findings AS (
   SELECT import_id,count(*) AS saved FROM private_product_findings
   WHERE user_id=p_user AND removed_at IS NULL AND import_id IN (SELECT id FROM owned) GROUP BY import_id
 )
 SELECT to_jsonb(m)||jsonb_build_object('discovery_products',coalesce(d.total,0),'selected_products',coalesce(j.items,'[]'::jsonb),
    'found_products',coalesce(p.found,0),'saved_products',coalesce(p.saved,0)+coalesce(f.saved,0),'missing_products',coalesce(p.missing,0))
 FROM base m JOIN owned i ON i.id=m.import_id LEFT JOIN discovery d ON d.content_source_id=i.content_source_id
 LEFT JOIN selected_json j ON j.import_id=i.id LEFT JOIN product_counts p ON p.import_id=i.id LEFT JOIN findings f ON f.import_id=i.id
$$;

-- Revisions are transactional. A stamp and its derived rows are built in one
-- statement snapshot. Hash collisions only cause conservative recomputation.
CREATE TABLE public.find_history_owner_epoch (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  revision bigint NOT NULL
);
CREATE TABLE public.find_history_shared_epoch (
  domain text NOT NULL, bucket int NOT NULL, revision bigint NOT NULL,
  PRIMARY KEY(domain,bucket)
);
CREATE TABLE public.find_history_index_header (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_revision bigint NOT NULL, shared_stamp jsonb NOT NULL, totals jsonb NOT NULL
);
CREATE TABLE public.find_history_index_rows (
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id uuid NOT NULL REFERENCES public.user_imports(id) ON DELETE CASCADE, created_at timestamptz NOT NULL, source text NOT NULL,
  category text NOT NULL, product_saved boolean NOT NULL, place_saved boolean NOT NULL,
  PRIMARY KEY(owner_id,id)
);
CREATE INDEX find_history_index_order ON public.find_history_index_rows(owner_id,created_at DESC,id DESC);
CREATE INDEX find_history_index_category ON public.find_history_index_rows(owner_id,category,created_at DESC,id DESC);
CREATE INDEX find_history_index_source ON public.find_history_index_rows(owner_id,source,created_at DESC,id DESC);
CREATE INDEX find_history_index_saved ON public.find_history_index_rows(owner_id,created_at DESC,id DESC) WHERE product_saved OR place_saved;
ALTER TABLE public.find_history_owner_epoch ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.find_history_shared_epoch ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.find_history_index_header ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.find_history_index_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.find_history_owner_epoch,public.find_history_shared_epoch,public.find_history_index_header,
 public.find_history_index_rows FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.find_history_bucket(id uuid) RETURNS int LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
 AS $$SELECT (get_byte(uuid_send(id),14) & 15)*256 + get_byte(uuid_send(id),15)$$;

-- Use transition tables so bulk writes advance each key only once per statement.
CREATE FUNCTION public.find_history_invalidate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=public,pg_temp AS $$
DECLARE changed text; statement text;
BEGIN
 IF TG_OP='TRUNCATE' THEN
   DELETE FROM find_history_index_header;
   RETURN NULL;
 END IF;
 IF TG_OP='INSERT' THEN changed:='SELECT '||TG_ARGV[1]||' AS key FROM new_rows';
 ELSIF TG_OP='DELETE' THEN changed:='SELECT '||TG_ARGV[1]||' AS key FROM old_rows';
 ELSE
   -- Only invalidate values that the counts projection actually reads.
   changed:=format('SELECT %1$I AS key FROM ((SELECT %2$s FROM old_rows EXCEPT ALL SELECT %2$s FROM new_rows)
     UNION ALL (SELECT %2$s FROM new_rows EXCEPT ALL SELECT %2$s FROM old_rows)) difference',TG_ARGV[1],TG_ARGV[2]);
 END IF;
 IF TG_ARGV[0]='owner' THEN
   statement:='INSERT INTO find_history_owner_epoch AS e SELECT a.id,1 FROM auth.users a JOIN
    (SELECT DISTINCT key FROM ('||changed||') d) k ON a.id=k.key ORDER BY a.id
    ON CONFLICT(owner_id) DO UPDATE SET revision=e.revision+1';
 ELSE
   statement:=format('INSERT INTO find_history_shared_epoch AS e
    SELECT %L, bucket,1 FROM (SELECT DISTINCT find_history_bucket(key) AS bucket FROM (%s) d WHERE key IS NOT NULL) k
    ORDER BY bucket ON CONFLICT(domain,bucket) DO UPDATE SET revision=e.revision+1',TG_ARGV[0],changed);
 END IF;
 EXECUTE statement;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.find_history_invalidate() FROM PUBLIC,anon,authenticated,service_role;

DO $$
DECLARE dep record; action text; transition text;
BEGIN
 FOR dep IN SELECT * FROM (VALUES
  ('user_imports','owner','user_id','id,user_id,created_at,platform,content_source_id,hidden_at,interest_kind,interest_note,intent_revision,find_note_revision,stash_sync_state,stash_sync_attempt_id'),
  ('cart_items','owner','user_id','user_id,catalog_product_id,discovered_product_id,removed_at'),
  ('private_product_findings','owner','user_id','user_id,import_id,removed_at'),
  ('user_place_saves','owner','user_id','user_id,place_id,content_source_place_id,removed_at'),
  ('user_import_product_reviews','owner','user_id','user_id,import_id,source_product_id,product_id,state'),
  ('content_sources','source','id','id,media_kind,processing_status,failure_reason,queued_at'),
  ('content_source_import_progress','source','content_source_id','content_source_id,attempt_id,started_at,product_status,place_status'),
  ('content_source_places','source','content_source_id','id,content_source_id,place_id,retired_at'),
  ('content_source_products','source','content_source_id','id,content_source_id,catalog_product_id,discovered_product_id,evidence->>''refinedFinding'' AS refined,evidence->''discoveryEligible'' AS discovery'),
  ('catalog_products','catalog','id','id,status,merged_into_id'),
  ('discovered_products','catalog','id','id,catalog_product_id')
 ) t(tbl,domain,key,cols) LOOP
   FOREACH action IN ARRAY ARRAY['INSERT','UPDATE','DELETE','TRUNCATE'] LOOP
     transition:=CASE action WHEN 'INSERT' THEN 'REFERENCING NEW TABLE AS new_rows'
       WHEN 'DELETE' THEN 'REFERENCING OLD TABLE AS old_rows'
       WHEN 'UPDATE' THEN 'REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows' ELSE '' END;
     EXECUTE format('CREATE TRIGGER %I AFTER %s ON public.%I %s FOR EACH STATEMENT EXECUTE FUNCTION public.find_history_invalidate(%L,%L,%L)',
      'find_history_invalidate_'||lower(action),action,dep.tbl,transition,dep.domain,dep.key,dep.cols);
   END LOOP;
 END LOOP;
END $$;

CREATE FUNCTION public.find_history_index_current(p_user uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path=public,pg_temp AS $$
 SELECT h.totals FROM find_history_index_header h WHERE h.owner_id=p_user
 AND h.owner_revision=coalesce((SELECT revision FROM find_history_owner_epoch WHERE owner_id=p_user),0)
 AND NOT EXISTS (
   SELECT FROM jsonb_each(h.shared_stamp) v
   JOIN find_history_shared_epoch e ON e.domain=split_part(v.key,':',1) AND e.bucket=split_part(v.key,':',2)::int
   WHERE e.revision<>(v.value::text)::bigint
 )
$$;

CREATE FUNCTION public.find_history_build_index(p_user uuid) RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER
 SET search_path=public,pg_temp AS $$
BEGIN
 DELETE FROM find_history_index_rows WHERE owner_id=p_user;
 -- The dependency set includes selected candidates, cart aliases and all links
 -- along catalog merge chains. Track absent target IDs too, for later insertion.
 WITH RECURSIVE owned AS MATERIALIZED (
   SELECT id,content_source_id,CASE WHEN platform IN ('image','instagram','youtube') THEN platform ELSE 'web' END source
   FROM user_imports WHERE user_id=p_user AND hidden_at IS NULL
 ), product_refs AS (
   SELECT catalog_product_id c,discovered_product_id d FROM cart_items WHERE user_id=p_user
   UNION SELECT p.catalog_product_id,p.discovered_product_id FROM content_source_products p
     WHERE p.content_source_id IN (SELECT content_source_id FROM owned)
   UNION SELECT r.product_id,r.product_id FROM user_import_product_reviews r JOIN owned o ON o.id=r.import_id
     WHERE r.user_id=p_user AND r.state='accepted'
 ), catalog_path(id,depth) AS (
   SELECT id,1 FROM (SELECT c AS id FROM product_refs UNION SELECT d.catalog_product_id FROM discovered_products d
     JOIN product_refs r ON d.id=r.d) raw WHERE id IS NOT NULL
   UNION SELECT p.merged_into_id,k.depth+1 FROM catalog_path k JOIN catalog_products p ON p.id=k.id
     WHERE k.depth<16 AND p.status='MERGED' AND p.merged_into_id IS NOT NULL
 ), deps AS (
   SELECT 'source' AS domain,find_history_bucket(content_source_id) bucket FROM owned WHERE content_source_id IS NOT NULL
   UNION SELECT 'catalog',find_history_bucket(id) FROM catalog_path
   UNION SELECT 'catalog',find_history_bucket(d) FROM product_refs WHERE d IS NOT NULL
 ), stamp AS (
   SELECT coalesce(jsonb_object_agg(k.domain||':'||k.bucket,coalesce(e.revision,0)),'{}') shared
   FROM deps k LEFT JOIN find_history_shared_epoch e USING(domain,bucket)
 ), states AS MATERIALIZED (
   SELECT p_user owner_id,s.id,s.created_at,o.source,s.category,s.product_saved,s.place_saved
   FROM find_history_states(p_user,'all') s JOIN owned o USING(id)
 ), written AS (
   INSERT INTO find_history_index_rows SELECT * FROM states
 ), totals AS (
   SELECT scope,kind,jsonb_build_object('all',count(*),'saved',count(*) FILTER(WHERE product_saved OR place_saved),
     'attention',count(*) FILTER(WHERE category='attention'),'completed',count(*) FILTER(WHERE category='completed'),
     'processing',count(*) FILTER(WHERE category='processing')) counts
   FROM states CROSS JOIN LATERAL (VALUES ('all'),(source)) scopes(scope)
   CROSS JOIN LATERAL (VALUES ('all',true),('product',product_saved),('place',place_saved)) kinds(kind,include)
   WHERE include GROUP BY scope,kind
 )
 INSERT INTO find_history_index_header AS h(owner_id,owner_revision,shared_stamp,totals)
 SELECT p_user,coalesce((SELECT revision FROM find_history_owner_epoch WHERE owner_id=p_user),0),
   shared,coalesce((SELECT jsonb_object_agg(scope||':'||kind,counts) FROM totals),'{}') FROM stamp
 ON CONFLICT(owner_id) DO UPDATE SET owner_revision=excluded.owner_revision,shared_stamp=excluded.shared_stamp,totals=excluded.totals;
END $$;

CREATE FUNCTION public.find_history_index_page(p_user uuid,p_source text,p_filter text,p_limit int,p_before timestamptz,
 p_before_id uuid,p_counts_only boolean,p_kind text) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp SET plan_cache_mode=force_custom_plan AS $$
 WITH valid AS MATERIALIZED (SELECT find_history_index_current(p_user) totals),
 keys AS MATERIALIZED (
  SELECT r.id,r.created_at FROM find_history_index_rows r WHERE NOT p_counts_only AND r.owner_id=p_user
   AND (p_before IS NULL OR (r.created_at,r.id)<(p_before,p_before_id))
   AND (p_source='all' OR r.source=p_source) AND (p_kind IS NULL OR (p_kind='place' AND r.place_saved) OR (p_kind='product' AND r.product_saved))
   AND (p_filter='all' OR r.category=p_filter OR (p_filter='saved' AND (r.product_saved OR r.place_saved)))
   ORDER BY r.created_at DESC,r.id DESC LIMIT p_limit+1
 ), page AS MATERIALIZED (SELECT * FROM keys ORDER BY created_at DESC,id DESC LIMIT p_limit)
 SELECT CASE WHEN totals IS NOT NULL THEN jsonb_build_object('counts',coalesce(totals->(p_source||':'||coalesce(p_kind,'all')),
   '{"all":0,"saved":0,"attention":0,"processing":0,"completed":0}'::jsonb),
   'items',CASE WHEN p_counts_only THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(item ORDER BY created_at DESC,id DESC)
    FROM find_read_rows(p_user,ARRAY(SELECT id FROM page))),'[]'::jsonb) END,
   'cursor',CASE WHEN (SELECT count(*) FROM keys)>p_limit THEN (SELECT jsonb_build_object('id',id,'created_at',created_at)
    FROM page ORDER BY created_at,id LIMIT 1) END) END FROM valid
$$;

-- Existing signatures and their read-only access are preserved. Only callers
-- opting into the indexed POST overload can populate this derived data.
CREATE FUNCTION public.find_history_cached_page(p_user uuid,p_source text,p_filter text,p_limit int,p_before timestamptz,
 p_before_id uuid,p_counts_only boolean,p_kind text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF p_user IS NULL OR p_source IS NULL OR p_source NOT IN ('all','web','image','instagram','youtube')
 OR p_filter IS NULL OR p_filter NOT IN ('all','saved','attention','completed','processing')
 OR p_kind NOT IN ('product','place') OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
 OR (p_before IS NULL)<>(p_before_id IS NULL) THEN RAISE EXCEPTION 'Invalid Find query' USING ERRCODE='22023'; END IF;
 result:=find_history_index_page(p_user,p_source,p_filter,p_limit,p_before,p_before_id,p_counts_only,p_kind);
 IF result IS NOT NULL THEN RETURN result; END IF;
 IF current_setting('transaction_read_only')='off' AND EXISTS(SELECT FROM auth.users WHERE id=p_user) THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('find-history-index:'||p_user::text,0));
   result:=find_history_index_page(p_user,p_source,p_filter,p_limit,p_before,p_before_id,p_counts_only,p_kind);
   IF result IS NOT NULL THEN RETURN result; END IF;
   BEGIN
     PERFORM find_history_build_index(p_user);
   EXCEPTION WHEN foreign_key_violation THEN
     -- An import or account can be erased while its old snapshot is being read.
     -- No partial index survives the subtransaction.
     RETURN find_history_scoped_page(p_user,p_source,p_filter,p_limit,p_before,p_before_id,p_counts_only,p_kind);
   END;
   result:=find_history_index_page(p_user,p_source,p_filter,p_limit,p_before,p_before_id,p_counts_only,p_kind);
   IF result IS NOT NULL THEN RETURN result; END IF;
 END IF;
 RETURN find_history_scoped_page(p_user,p_source,p_filter,p_limit,p_before,p_before_id,p_counts_only,p_kind);
END $$;
CREATE FUNCTION public.find_query(p_index boolean,p_user uuid,p_mode text DEFAULT 'list',p_limit integer DEFAULT 20,
 p_before timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL,p_filter text DEFAULT 'all',p_ids uuid[] DEFAULT NULL)
 RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp SET statement_timeout='25s' AS $$
 SELECT CASE WHEN p_index AND p_mode IN ('list','counts') THEN
   find_history_cached_page(p_user,'all',p_filter,p_limit,p_before,p_before_id,p_mode='counts',NULL)
 ELSE find_query(p_user,p_mode,p_limit,p_before,p_before_id,p_filter,p_ids) END
$$;
CREATE FUNCTION public.find_query_by_source(p_index boolean,p_user uuid,p_source text,p_filter text DEFAULT 'all',
 p_limit integer DEFAULT 20,p_before timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL)
 RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp SET statement_timeout='25s' AS $$
 SELECT CASE WHEN p_index THEN find_history_cached_page(p_user,p_source,p_filter,p_limit,p_before,p_before_id,false,NULL)
 ELSE find_query_by_source(p_user,p_source,p_filter,p_limit,p_before,p_before_id) END
$$;
CREATE FUNCTION public.find_query_by_source_kind(p_index boolean,p_user uuid,p_source text,p_saved_kind text,p_filter text DEFAULT 'all',
 p_limit integer DEFAULT 20,p_before timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL)
 RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp SET statement_timeout='25s' AS $$
 SELECT CASE WHEN p_index AND p_saved_kind IS NOT NULL THEN find_history_cached_page(p_user,p_source,p_filter,p_limit,p_before,p_before_id,false,p_saved_kind)
 ELSE find_query_by_source_kind(p_user,p_source,p_saved_kind,p_filter,p_limit,p_before,p_before_id) END
$$;

REVOKE ALL ON FUNCTION public.find_history_build_index(uuid),public.find_history_index_current(uuid),
 public.find_history_index_page(uuid,text,text,int,timestamptz,uuid,boolean,text),
 public.find_history_cached_page(uuid,text,text,int,timestamptz,uuid,boolean,text),public.find_history_bucket(uuid)
 FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.find_query(boolean,uuid,text,int,timestamptz,uuid,text,uuid[]),
 public.find_query_by_source(boolean,uuid,text,text,int,timestamptz,uuid),
 public.find_query_by_source_kind(boolean,uuid,text,text,text,int,timestamptz,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_query(boolean,uuid,text,int,timestamptz,uuid,text,uuid[]),
 public.find_query_by_source(boolean,uuid,text,text,int,timestamptz,uuid),
 public.find_query_by_source_kind(boolean,uuid,text,text,text,int,timestamptz,uuid) TO service_role;
COMMIT;
