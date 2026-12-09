INSERT INTO auth.users VALUES ('ab000000-0000-4000-8000-000000000001');
INSERT INTO users(id) VALUES ('ab000000-0000-4000-8000-000000000001');
INSERT INTO catalog_products(id,name,status,category) SELECT md5('item'||n)::uuid,'Product '||n,'ACTIVE',
 CASE WHEN n=1 THEN 'rare' ELSE 'electronics' END FROM generate_series(1,7000) n;
INSERT INTO cart_items(user_id,id,catalog_product_id,added_at)
 SELECT 'ab000000-0000-4000-8000-000000000001',md5('key'||n)::uuid,md5('item'||n)::uuid,'2026-01-01'::timestamptz + (n/3)*interval '1 microsecond' FROM generate_series(1,7000) n;
INSERT INTO content_source_products(id) SELECT md5('key'||n)::uuid FROM generate_series(7001,10000) n;
INSERT INTO private_product_findings(user_id,source_product_id,snapshot,saved_at)
 SELECT 'ab000000-0000-4000-8000-000000000001',md5('key'||n)::uuid,jsonb_build_object('title','Private '||n,'observation',jsonb_build_object('productType',CASE WHEN n=7001 THEN 'Rare finding' ELSE 'electronics' END)),
 '2026-01-01'::timestamptz+(n/3)*interval '1 microsecond' FROM generate_series(7001,10000) n;
ANALYZE cart_items;
ANALYZE private_product_findings;
DO $$
DECLARE u uuid:='ab000000-0000-4000-8000-000000000001'; page jsonb; lastrow jsonb; result_count int;
 visited int:=0; page_count int:=0; last_stamp timestamptz; last_id uuid; last_kind text; facets jsonb;
BEGIN
 SELECT stash_product_facets(u) INTO facets;
 IF (SELECT sum((f->>'total')::int) FROM jsonb_array_elements(facets) f)<>10000 THEN RAISE EXCEPTION 'Incorrect facet counts'; END IF;
 CREATE TEMP TABLE seen(kind text,id uuid,PRIMARY KEY(kind,id));
 LOOP
  SELECT jsonb_agg(to_jsonb(k) ORDER BY stamp DESC,id DESC,kind DESC) INTO page FROM stash_product_window(u,last_stamp,last_id,last_kind,25) k;
  EXIT WHEN page IS NULL;
  INSERT INTO seen SELECT k->>'kind',(k->>'id')::uuid FROM jsonb_array_elements(page) WITH ORDINALITY p(k,n) WHERE n<=24;
  visited:=visited+least(24,jsonb_array_length(page)); page_count:=page_count+1;
  EXIT WHEN jsonb_array_length(page)<=24;
  lastrow:=page->23;last_stamp:=(lastrow->>'stamp')::timestamptz;last_id:=(lastrow->>'id')::uuid;last_kind:=lastrow->>'kind';
  IF page_count=1 THEN
    UPDATE private_product_findings SET removed_at=now() WHERE user_id=u AND source_product_id=last_id;
  END IF;
 END LOOP;
 IF visited<>10000 OR page_count<>417 THEN RAISE EXCEPTION 'Page coverage %, %',visited,page_count; END IF;
 IF (SELECT id FROM stash_product_window(u,NULL,NULL,NULL,25,'{"catalog":["rare"]}')) IS DISTINCT FROM md5('key1')::uuid THEN RAISE EXCEPTION 'Missing older rare catalog product'; END IF;
 IF (SELECT id FROM stash_product_window(u,NULL,NULL,NULL,25,'{"finding":["Rare finding"]}')) IS DISTINCT FROM md5('key7001')::uuid THEN RAISE EXCEPTION 'Missing older rare finding'; END IF;
 IF jsonb_array_length(stash_finding_page_read(u,ARRAY[md5('key7001')::uuid]))<>1 OR
 jsonb_array_length(stash_finding_page_read(gen_random_uuid(),ARRAY[md5('key7001')::uuid]))<>0 THEN RAISE EXCEPTION 'Finding projection scope'; END IF;
 UPDATE private_product_findings SET removed_at=NULL WHERE user_id=u AND removed_at IS NOT NULL;
 IF has_function_privilege('authenticated','stash_product_window(uuid,timestamptz,uuid,text,int,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Grant leaked';END IF;
END $$;
SELECT 'PASS 10000 saves, 417 pages, distinct IDs, microsecond ties, removed cursor, rare catalog and private categories and cross-owner isolation';

-- Compare identical JSON projections before/after windowing, independently of
-- network compression and catalog artwork size. Use a mixed first page.
UPDATE cart_items SET added_at='2026-02-01' WHERE catalog_product_id IN
 (SELECT md5('item'||n)::uuid FROM generate_series(2,13) n);
WITH all_rows AS MATERIALIZED (
 SELECT c.id,c.added_at AS stamp,'cart' AS kind,jsonb_build_object('id',c.id,'title',p.name,'category',p.category,'stamp',c.added_at) AS payload
 FROM cart_items c JOIN catalog_products p ON p.id=c.catalog_product_id WHERE c.user_id='ab000000-0000-4000-8000-000000000001' AND c.removed_at IS NULL
 UNION ALL SELECT f.source_product_id,f.saved_at,'finding',f.snapshot||jsonb_build_object('id',f.source_product_id,'stamp',f.saved_at)
 FROM private_product_findings f WHERE f.user_id='ab000000-0000-4000-8000-000000000001' AND f.removed_at IS NULL
), first AS (SELECT * FROM all_rows ORDER BY stamp DESC,id DESC,kind DESC LIMIT 24)
SELECT format('Fixture payload bytes: all %s rows %s bytes, first %s rows %s bytes (%s cart, %s finding)',
 (SELECT count(*) FROM all_rows),(SELECT octet_length(jsonb_agg(payload)::text) FROM all_rows),
 count(*),octet_length(jsonb_agg(payload)::text),count(*) FILTER(WHERE kind='cart'),count(*) FILTER(WHERE kind='finding')) FROM first;
EXPLAIN (ANALYZE,BUFFERS,COSTS OFF) SELECT * FROM (
 (SELECT id,added_at,'cart'::text FROM cart_items WHERE user_id='ab000000-0000-4000-8000-000000000001' AND removed_at IS NULL ORDER BY added_at DESC,id DESC LIMIT 25)
 UNION ALL (SELECT source_product_id,saved_at,'finding'::text FROM private_product_findings WHERE user_id='ab000000-0000-4000-8000-000000000001' AND removed_at IS NULL ORDER BY saved_at DESC,source_product_id DESC LIMIT 25)
) q ORDER BY 2 DESC,1 DESC,3 DESC LIMIT 25;
EXPLAIN (ANALYZE,BUFFERS,COSTS OFF) SELECT stash_product_facets('ab000000-0000-4000-8000-000000000001');
