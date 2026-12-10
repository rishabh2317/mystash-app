"""Release-counts parity and timings on source-linked Finds."""
import json
import os
from statistics import median
from concurrent.futures import ThreadPoolExecutor

def check(sql, root):
    size = int(os.environ.get('MYSTASH_SCALE_RECORDS', '1000'))
    assert size in (1000, 10000)
    user = '70000000-0000-4000-8000-000000000010'
    other = '70000000-0000-4000-8000-000000000011'
    product = '70000000-0000-4000-8000-000000000020'
    sql(f"""INSERT INTO catalog_products(id) VALUES ('{product}');
      INSERT INTO catalog_products(id) SELECT md5('scale-sku-'||n)::uuid FROM generate_series(2,{size}) n;
      INSERT INTO auth.users VALUES ('{user}'),('{other}');
      INSERT INTO content_sources(id,platform,external_id,canonical_url,media_kind,processing_status,pipeline_version)
      SELECT md5('count-source-'||n)::uuid,'web','scale-'||n,'https://fixture.invalid/scale/'||n,'WEB_PAGE','READY','fixture'
      FROM generate_series(1,{size}) n;
      INSERT INTO content_source_products(content_source_id,position,external_id,name,extraction_method,processor_version,catalog_product_id)
      SELECT md5('count-source-'||n)::uuid,0,'sku','Fixture','cache','fixture',CASE WHEN n=1 THEN '{product}'::uuid ELSE md5('scale-sku-'||n)::uuid END FROM generate_series(1,{size}) n;
      INSERT INTO user_imports(user_id,raw_input,source_url,normalized_url,dedupe_key,platform,content_source_id,stash_sync_state)
      SELECT '{user}','fixture','fixture','fixture','scale-'||n,CASE WHEN n%5=0 THEN 'youtube' ELSE 'web' END,
        md5('count-source-'||n)::uuid,CASE WHEN n%2=0 THEN 'complete' ELSE 'pending' END FROM generate_series(1,{size}) n;
      INSERT INTO cart_items(user_id,catalog_product_id) SELECT '{user}',CASE WHEN n=1 THEN '{product}'::uuid ELSE md5('scale-sku-'||n)::uuid END FROM generate_series(1,{size}) n;
      UPDATE user_imports SET stash_sync_state=CASE WHEN split_part(dedupe_key,'-',2)::int%2=0 THEN 'complete' ELSE 'pending' END WHERE user_id='{user}';
      ANALYZE user_imports; ANALYZE content_sources; ANALYZE content_source_products;""")
    rpc = f"find_query('{user}','counts')"
    page = f"find_query_by_source_kind('{user}','youtube','product','processing',7)"
    def response(call):
        return json.loads(sql('select '+call))
    def measure(call):
        return json.loads(sql('explain (analyze,format json) select '+call))[0]['Execution Time']
    def verify_live():
        assert response(rpc) == response(f"find_history_scoped_page('{user}','all','all',20,null,null,true,null)")
    before = response(rpc)
    before_page = response(page)
    assert before['counts']==dict(all=size,saved=size,attention=0,processing=size//2,completed=size//2), before
    assert len(before_page['items'])==7 and before_page['cursor']
    old = median(measure(rpc) for _ in range(5))
    old_page = median(measure(page) for _ in range(5))
    sql((root/'supabase/migrations/20261210190000_find_history_counts_index.sql').read_text())
    # Populate revision buckets via real writes, as for a newly launched app.
    # Restore the original input values before comparing timed responses.
    sql(f"""begin;
      create temp table old_queue on commit drop as select id,queued_at from content_sources where external_id like 'scale-%';
      update content_sources s set queued_at=now() from old_queue q where q.id=s.id;
      update content_sources s set queued_at=q.queued_at from old_queue q where q.id=s.id;
      create temp table skus on commit drop as select catalog_product_id id from cart_items where user_id='{user}';
      update catalog_products c set status='MERGED' from skus k where c.id=k.id;
      update catalog_products c set status='ACTIVE' from skus k where c.id=k.id;
      commit;""")
    rpc = rpc.replace("find_query(", "find_query(true,")
    page = page.replace("find_query_by_source_kind(", "find_query_by_source_kind(true,")
    # A read-only replica can serve a cold account without writing.
    assert json.loads(sql('begin read only; select '+rpc+'; commit'))==before
    # Roll back the page-first build to measure a genuinely missing projection
    # for both entry points, on identical inputs.
    cold_page = json.loads(sql('begin; explain (analyze,format json) select '+page+'; rollback'))[0]['Execution Time']
    assert sql(f"select find_history_index_current('{user}') is null")=='t'
    cold = measure(rpc)
    assert response(rpc)==before and response(page)==before_page
    warm = median(measure(rpc) for _ in range(5))
    warm_page = median(measure(page) for _ in range(5))
    assert response(f"find_query(true,'{other}','counts')")['counts']['all']==0
    assert sql(f"select find_history_index_current('{user}') is not null")=='t'
    def current():
        return sql(f"select find_history_index_current('{user}') is not null")=='t'
    # Compare every filter shape including empty scopes and cursor lookahead.
    assert sql(f"""select bool_and(find_history_index_page('{user}',src,status,1,null,null,false,kind)
      =find_history_scoped_page('{user}',src,status,1,null,null,false,kind))
      from unnest(array['all','web','youtube','instagram','image']) src,
           unnest(array['all','attention','saved','processing','completed']) status,
           unnest(array[null,'product','place']::text[]) kind""")=='t'
    src2="md5('count-source-2')::uuid"
    imp=f"(select id from user_imports where user_id='{user}' and content_source_id={src2})"
    sku=f"(select id from content_source_products where content_source_id={src2})"
    live=f"find_history_scoped_page('{user}','all','all',20,null,null,true,null)"
    def rollback_check(mutation):
        result=sql(f"""begin; {mutation}; select find_history_index_current('{user}') is null;
          select {rpc}={live}; rollback;""")
        assert result.splitlines()[-2:]==['t','t'],(mutation,result)
    rollback_check(f"insert into content_source_import_progress(content_source_id,attempt_id,product_status,place_status) values({src2},gen_random_uuid(),'running','complete')")
    rollback_check(f"insert into user_import_product_reviews(user_id,import_id,source_product_id,candidate_key,state,product_id) values('{user}',{imp},{sku},repeat('a',64),'accepted','{product}')")
    rollback_check(f"insert into users(id) values('{user}') on conflict do nothing; insert into private_product_findings(user_id,import_id,source_product_id,snapshot) values('{user}',{imp},{sku},'{{}}')")
    hypothesis="md5('count-place-lead')::uuid"
    add_place=f"insert into content_source_places(id,content_source_id,extracted_name,resolution_state,unresolved_reason,hypothesis_key) values ({hypothesis},{src2},'Cafe','unresolved','ambiguous','scale-cafe')"
    rollback_check(add_place)
    rollback_check(add_place+f"; select {rpc}; insert into user_place_saves(user_id,content_source_id,content_source_place_id,user_import_id) values('{user}',{src2},{hypothesis},{imp})")
    discovered="md5('scale-discovered')::uuid"
    rollback_check(f"""insert into discovered_products(id,identity_key,name) values({discovered},'scale-only','Fixture');
      update content_source_products set catalog_product_id=null,discovered_product_id={discovered} where id={sku};
      select {rpc}; update discovered_products set catalog_product_id='{product}' where id={discovered}""")
    intermediate="md5('scale-intermediate')::uuid"
    destination="md5('scale-destination')::uuid"
    rollback_check(f"""insert into catalog_products(id) values({intermediate}),({destination});
      update catalog_products set status='MERGED',merged_into_id={intermediate} where id='{product}';
      select {rpc}; update catalog_products set status='MERGED',merged_into_id={destination} where id={intermediate}""")
    # Rolled-back changes leave the committed projection valid.
    assert current()
    src="md5('count-source-1')::uuid"
    sql(f"update content_sources set processing_status='FAILED',failure_reason='exact_product_photo_unavailable' where id={src}")
    assert not current()
    # Concurrent readers of an expired projection must converge.
    with ThreadPoolExecutor(max_workers=4) as pool:
        races = list(pool.map(lambda _:response(rpc),range(4)))
    assert all(r==races[0] for r in races) and races[0]['counts']['attention']==1
    verify_live()
    for mutation in [
      f"update cart_items set removed_at=now() where user_id='{user}'",
      f"update user_imports set hidden_at=now() where user_id='{user}' and content_source_id={src}",
      f"update content_source_products set evidence=jsonb_build_object('refinedFinding',true) where content_source_id=md5('count-source-2')::uuid",
      f"update catalog_products set status='MERGED' where id='{product}'",
    ]:
        sql(mutation)
        assert not current(), mutation
        verify_live()
    assert sql("select has_table_privilege('authenticated','find_history_index_rows','select') OR has_function_privilege('anon','find_history_build_index(uuid)','execute')")=='f'
    print(f'{size} linked Finds, counts median {old} ms before, {warm} ms warm after; first rebuild {cold} ms')
    print(f'{size} linked Finds, source/kind/status page median {old_page} ms before, {warm_page} ms warm after; first rebuild {cold_page} ms')
    print('PASS owner isolation, read-only fallback, exact counts, cursor, four concurrent readers, source/cart/history/catalog invalidation')
