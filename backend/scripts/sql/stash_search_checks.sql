-- Independent of performance fixtures. Each search uses an actual saved membership.
BEGIN;
DO $$
DECLARE
 owner_id uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); source_id uuid:=gen_random_uuid();
 import_id uuid:=gen_random_uuid(); lead_a uuid:=gen_random_uuid(); lead_b uuid:=gen_random_uuid();
 save_a uuid:=gen_random_uuid(); save_b uuid:=gen_random_uuid(); product uuid:=gen_random_uuid();
 line uuid:=gen_random_uuid(); rev text; page jsonb;
BEGIN
 INSERT INTO auth.users VALUES(owner_id),(outsider);
 INSERT INTO users(id) VALUES(owner_id),(outsider);
 INSERT INTO content_sources(id) VALUES(source_id);
 INSERT INTO user_imports(id,user_id,content_source_id) VALUES(import_id,owner_id,source_id);
 INSERT INTO discovered_products(id,name,identity_key,metadata) VALUES(product,'Studio monitors',product::text,'{"sku":"SP-22"}');
 INSERT INTO cart_items(id,user_id,discovered_product_id) VALUES(line,owner_id,product);
 page:=stash_search_page(owner_id,'products','sp22','sp22',ARRAY['sp22'],null,null,null,null);
 IF (page#>>'{rows,0,id}') IS DISTINCT FROM line::text THEN RAISE EXCEPTION 'Missing discovered SKU'; END IF;
 -- An exact alphabetic SKU must win even when 25 title prefixes could fill the page.
 UPDATE discovered_products SET metadata='{"sku":"SP-22","mpn":"AZURE"}' WHERE id=product;
 WITH candidates AS (
    INSERT INTO discovered_products(name,identity_key)
    SELECT 'Azure accessory '||i,gen_random_uuid()::text FROM generate_series(1,30) i RETURNING id
 ) INSERT INTO cart_items(user_id,discovered_product_id) SELECT owner_id,id FROM candidates;
 page:=stash_search_page(owner_id,'products','azure','azure',ARRAY['azure'],null,null,null,null);
 IF jsonb_array_length(page->'rows') IS DISTINCT FROM 25 OR page#>>'{rows,0,id}' IS DISTINCT FROM line::text
 THEN RAISE EXCEPTION 'Exact identifier lost to title prefixes'; END IF;
 rev:=page->>'revision';
 UPDATE cart_items SET user_id=outsider WHERE id=line;
 IF stash_search_page(owner_id,'products','sp22','sp22',ARRAY['sp22'],null,null,rev,null)->>'stale' IS DISTINCT FROM 'true'
 OR stash_search_page(owner_id,'products','sp22','sp22',ARRAY['sp22'],null,null,null,null)->'rows'<>'[]'
 OR (stash_search_page(outsider,'products','sp22','sp22',ARRAY['sp22'],null,null,null,null)#>>'{rows,0,id}') IS DISTINCT FROM line::text
 THEN RAISE EXCEPTION 'Membership transfer isolation'; END IF;
 INSERT INTO content_source_places(id,content_source_id,extracted_name,locality,category,resolution_state,unresolved_reason,hypothesis_key)
 VALUES (lead_a,source_id,'Lotus','Indiranagar','Café','unresolved','ambiguous','a'),
        (lead_b,source_id,'Lotus coffeehouse','Indiranagar','Café','unresolved','ambiguous','b');
 INSERT INTO user_place_saves(id,user_id,content_source_place_id,content_source_id,user_import_id)
 VALUES(save_a,owner_id,lead_a,source_id,import_id),(save_b,owner_id,lead_b,source_id,import_id);
 rev:=stash_place_revision(owner_id);
 PERFORM stash_place_facets_store(owner_id,rev,'{}',jsonb_build_object('cafes',jsonb_build_array(
   jsonb_build_object('saveId',save_a,'members',ARRAY[save_a,save_b],'id','group:lotus','addedAt',now()))));
 page:=stash_search_page(owner_id,'places','cafe in indiranagar','cafe in indiranagar',ARRAY['cafe','in','indiranagar'],'cafes',null,null,null);
 IF jsonb_array_length(page->'rows') IS DISTINCT FROM 1 OR jsonb_array_length(page#>'{rows,0,card,members}') IS DISTINCT FROM 2
 THEN RAISE EXCEPTION 'Grouped unresolved locality search'; END IF;
 IF (stash_search_page(owner_id,'places','lotus','lotus',ARRAY['lotus'],'hotels',null,null,null)->'rows') IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'Place category isolation'; END IF;
 UPDATE content_source_places SET extracted_name='Refined Lotus' WHERE id=lead_b;
 IF stash_search_page(owner_id,'places','lotus','lotus',ARRAY['lotus'],null,null,rev,null)->>'stale' IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'Missing Place revision'; END IF;
 UPDATE users SET deleted_at=now() WHERE id=outsider;
 BEGIN
   PERFORM stash_search_page(outsider,'products','sp22','sp22',ARRAY['sp22'],null,null,null,null);
   RAISE EXCEPTION 'Deleted account could search';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
ROLLBACK;
