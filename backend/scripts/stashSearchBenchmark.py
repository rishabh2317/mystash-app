"""Synthetic private Stash benchmarks. Called only by the disposable PostgreSQL harness."""
import json
import math
import os
import socket as net
import time
import urllib.request
import statistics
import subprocess


def benchmark(sql, root, socket, port):
    owners = {n: f'ab000000-0000-4000-8000-{n:012d}' for n in (100, 1000, 10000)}
    main = 'ab000000-0000-4000-8000-000000000001'
    for n, owner in owners.items():
        sql(f"""insert into auth.users values('{owner}'); insert into users(id) values('{owner}');
         insert into cart_items(user_id,id,catalog_product_id,added_at)
         select '{owner}',md5('{owner}'||n)::uuid,md5('item'||n)::uuid,now() from generate_series(1,{n*7//10}) n;
         insert into private_product_findings(user_id,source_product_id,snapshot,saved_at)
         select '{owner}',source_product_id,snapshot,saved_at from private_product_findings
         where user_id='{main}' order by source_product_id limit {n*3//10};
         insert into user_place_saves(id,user_id,place_id,save_origin)
         select md5('s{owner}'||n)::uuid,'{owner}',md5('venue'||n)::uuid,'direct' from generate_series(1,{n}) n;
         select stash_place_facets_store('{owner}',stash_place_revision('{owner}'),'{{}}',
           jsonb_build_object('other',(select jsonb_agg(jsonb_build_object('id','place:'||place_id,'members',array[id],'saveId',id,'addedAt',created_at))
             from user_place_saves where user_id='{owner}')));""")
    sql("""update catalog_products set name='Sony Bravia',model='X-90L',brand='Sony',metadata=jsonb_build_object('mpn','XR-7745','gtin','9876543210012','sku','ARRAKIS') where id=md5('item1')::uuid;
      update private_product_findings set snapshot='{"title":"Bhujia Sev","brand":"Haldiram","observation":{"productType":"snack","attributes":[{"value":"600 g"}]}}'
      where source_product_id=(select min(source_product_id::text)::uuid from private_product_findings);
      analyze;""")

    def call(owner,tab,q,after='null',revision='null'):
        return f"stash_search_page('{owner}','{tab}','{q}','{q}',string_to_array('{q}',' '),null,null,{revision},{after})"

    assert sql("select has_function_privilege('authenticated','stash_search_page(uuid,text,text,text,text[],text,jsonb,text,jsonb)','execute')").strip()=='f'
    assert sql(f"select {call(owners[100],'products','x90l')}->'rows'->0->>'id'=md5('{owners[100]}'||1)::uuid::text").strip()=='t'
    fixtures = [
        ('products','x90l',True), ('products','xr7745',True), ('products','arrakis',True), ('products','9876543210012',True), ('products','sony x90l',True),
        ('products','bravi',True), ('products','bravya',True),
        ('products','haldiram bhujia 600g',True), ('products','bhujia 600 g',True),
        ('products','haldiram bhujia 900g',False), ('products','x95z',False),
        ('places','venue 42',True), ('places','zzzxxyyy',False),
    ]
    for n,owner in owners.items():
        discounted_gains=[]
        finding_id=sql(f"select source_product_id from private_product_findings where user_id='{owner}' and snapshot->>'title'='Bhujia Sev'").strip()
        for tab,query,expected in fixtures:
            rows=json.loads(sql('select '+call(owner,tab,query)))['rows']
            assert bool(rows)==expected,(n,query,rows[:1])
            if expected:
                if tab=='places':
                    target=sql(f"select md5('s{owner}'||42)::uuid").strip()
                elif 'bhujia' in query:
                    target=finding_id
                else:
                    target=sql(f"select md5('{owner}'||1)::uuid").strip()
                rank=next((i for i,row in enumerate(rows[:10],1) if row['id']==target),None)
                discounted_gains.append(1/math.log2(1+rank) if rank else 0)
                assert rank==1,(n,query,rank)
        print(f'{n} saves: {len(fixtures)} lexical checks; single-relevant-item nDCG@10={statistics.mean(discounted_gains):.3f}',flush=True)
        for tab,query in [('products','product 42'),('places','venue 42')]:
            first=call(owner,tab,query)
            page=json.loads(sql('select '+first))
            assert page['rows'], (tab,n)
            cost=json.loads(sql('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT '+first))[0]['Plan']
            print(f'{tab} {n} first: shared hits={cost["Shared Hit Blocks"]} reads={cost["Shared Read Blocks"]} ')
            anchor=json.dumps({k:v for k,v in page['rows'][min(23,len(page['rows'])-1)].items() if k in ('id','stamp','kind','score')})
            for depth,statement in [('first',first),('after-selective-match',call(owner,tab,query,"'"+anchor+"'::jsonb","'"+page['revision']+"'"))]:
                script=socket/'bench.sql'
                script.write_text('SELECT '+statement+';\n')
                for clients in (1,10):
                    prefix=socket/'latency'
                    logs=list(socket.glob('latency.*'))
                    for path in logs:path.unlink()
                    subprocess.run(['pgbench','-n','-h',str(socket),'-p',port,'-U','postgres','-d','postgres',
                        '-f',str(script),'-c',str(clients),'-j',str(min(4,clients)),'-t','5','-l','--log-prefix',str(prefix)],
                        cwd=socket,check=True,stdout=subprocess.DEVNULL)
                    samples=sorted(int(line.split()[2])/1000 for path in socket.glob('latency.*') for line in path.read_text().splitlines())
                    print(f'{tab} {n} {depth} c={clients} SQL p50={statistics.median(samples):.1f} p95={samples[math.ceil(.95*len(samples))-1]:.1f}ms',flush=True)
    # A broad query exercises genuine keyset continuation with tied scores/timestamps.
    owner=owners[10000]
    for tab,q in [('products','product'),('places','venue')]:
        seen=set()
        after=rev='null'
        for depth in range(6):
            page=json.loads(sql('select '+call(owner,tab,q,after,rev)))
            rows=page['rows']
            assert len(rows)==25
            keys=[r['id'] for r in rows[:24]]
            assert not seen.intersection(keys)
            seen.update(keys)
            rev="'"+page['revision']+"'"
            anchor={k:rows[23][k] for k in ('id','stamp','kind','score')}
            after="'"+json.dumps(anchor)+"'::jsonb"
        print(f'{tab} 10000 broad query: six distinct pages, next-page execution plan:',sql(
            'EXPLAIN (ANALYZE,BUFFERS) SELECT '+call(owner,tab,q,after,rev)).strip(),flush=True)
    executable=os.environ.get('STASH_TEST_POSTGREST')
    if executable:
        # The scratch harness creates these base tables before Supabase's default grants.
        sql('GRANT SELECT ON catalog_products,users,content_sources TO service_role; ALTER TABLE user_place_save_sources ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now()')
        with net.socket() as probe:
            probe.bind(('127.0.0.1',0))
            test_port=probe.getsockname()[1]
        env={**os.environ,'PGRST_DB_URI':f'postgresql://postgres@/postgres?host={socket}&port={port}',
             'PGRST_DB_ANON_ROLE':'service_role','PGRST_SERVER_HOST':'127.0.0.1','PGRST_LOG_LEVEL':'error',
             'PGRST_SERVER_PORT':str(test_port),'PGRST_DB_POOL':'16','STASH_SEARCH_ENABLED':'true',
             'STASH_SEARCH_CURSOR_SECRET':'synthetic-local-per-run-benchmark-key','LOG_LEVEL':'silent'}
        server=subprocess.Popen([executable],env=env)
        try:
            for _ in range(100):
                try:
                    with urllib.request.urlopen(f'http://127.0.0.1:{test_port}/',timeout=1): break
                except OSError:
                    if server.poll() is not None: raise RuntimeError('Local PostgREST exited')
                    time.sleep(.1)
            subprocess.run(['node','--import','tsx','scripts/stashSearchApiBenchmark.ts',str(test_port)],
                           cwd=root/'backend',env=env,check=True)
        finally:
            server.terminate()
            server.wait(timeout=10)
    if os.environ.get('STASH_TEST_EXHAUSTIVE') == 'true':
        for tab,q,expected in [('products','product',6999),('places','venue',10000)]:
            owner=owners[10000]
            sql(f'''DO $verify$
             DECLARE result jsonb; anchor jsonb; rev text; seen int;
             BEGIN
               CREATE TEMP TABLE visited(id text PRIMARY KEY) ON COMMIT DROP;
               LOOP
                 result:=stash_search_page('{owner}','{tab}','{q}','{q}',ARRAY['{q}'],null,null,rev,anchor);
                 rev:=result->>'revision';
                 INSERT INTO visited SELECT entry->>'id' FROM jsonb_array_elements(result->'rows') WITH ORDINALITY t(entry,i) WHERE i<=24;
                 EXIT WHEN jsonb_array_length(result->'rows')<=24;
                 anchor:=result->'rows'->23;
               END LOOP;
               SELECT count(*) INTO seen FROM visited;
               IF seen<>{expected} THEN RAISE EXCEPTION 'Page coverage %',seen; END IF;
             END $verify$;''')
            print(f'{tab} full traversal: {expected} unique cards',flush=True)
    print('Synthetic refinement write:',sql("BEGIN; EXPLAIN (ANALYZE,BUFFERS,WAL) UPDATE catalog_products SET model='X-91L' WHERE id=md5('item1')::uuid; ROLLBACK").strip(),flush=True)
    owner=owners[100]
    rev=sql(f"select stash_search_revision('{owner}','products')").strip()
    sql(f"update cart_items set removed_at=now() where user_id='{owner}' and catalog_product_id=md5('item1')::uuid")
    assert json.loads(sql('select '+call(owner,'products','x90l',revision="'"+rev+"'")))['stale']
    assert not json.loads(sql('select '+call(owner,'products','x90l')))['rows']
    print('Search index sizes in bytes:',sql("select relname,pg_relation_size(oid) from pg_class where relkind='i' and relname like 'stash_search_%' order by relname"),flush=True)
