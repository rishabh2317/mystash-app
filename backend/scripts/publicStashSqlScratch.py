"""Real PostgreSQL tests on a disposable, Unix-socket-only cluster. No remote access."""
from pathlib import Path
import os, subprocess, tempfile, shutil, concurrent.futures, sys, time
ROOT=Path(__file__).resolve().parents[2]
work=Path(tempfile.mkdtemp(prefix='mystash-public-stash-pg-'))
env={**os.environ,'PGOPTIONS':'-c client_min_messages=warning'}
port='55439'
def command(args,**kw): return subprocess.run(args,check=True,text=True,env=env,**kw)
def sql(text): return command(['psql','-X','-q','-t','-A','-h',str(work),'-p',port,'-U','postgres','-v','ON_ERROR_STOP=1'],input=text,capture_output=True).stdout
try:
 command(['initdb','-D',str(work/'data'),'-U','postgres','-A','trust'],stdout=subprocess.DEVNULL)
 command(['pg_ctl','-D',str(work/'data'),'-o',f"-p {port} -k {work} -c listen_addresses=''",'-l',str(work/'log'),'-w','start'],stdout=subprocess.DEVNULL)
 sql('''CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role BYPASSRLS;
 CREATE SCHEMA auth;CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE TABLE public.users(id uuid PRIMARY KEY REFERENCES auth.users(id),username text,display_name text,profile_photo_url text,account_status text DEFAULT 'ACTIVE',deleted_at timestamptz);
 CREATE TABLE catalog_products(id uuid PRIMARY KEY,name text,brand text,image_url text,status text DEFAULT 'ACTIVE',merged_into_id uuid);
 CREATE TABLE content_sources(id uuid PRIMARY KEY);CREATE TABLE user_imports(id uuid PRIMARY KEY,user_id uuid,content_source_id uuid,hidden_at timestamptz);
 CREATE TABLE content_source_products(id uuid PRIMARY KEY,content_source_id uuid);
 ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
 GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
 ''')
 for name in ['20260811120000_cart_domain.sql','20260920180000_discovered_products.sql','20260930150000_places.sql']:
  sql((ROOT/'supabase/migrations'/name).read_text())
 sql('''ALTER TABLE cart_items ADD COLUMN removed_at timestamptz,ADD COLUMN explicit_action_at timestamptz;
 ALTER TABLE user_place_saves ADD COLUMN removed_at timestamptz,ADD COLUMN explicit_action_at timestamptz;
 ALTER TABLE content_source_places ADD COLUMN retired_at timestamptz;
 CREATE TABLE place_save_redirects(old_save_id uuid PRIMARY KEY,save_id uuid REFERENCES user_place_saves(id));
 CREATE TABLE user_place_save_sources(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),save_id uuid,user_id uuid,content_source_place_id uuid,content_source_id uuid,user_import_id uuid);
 CREATE FUNCTION import_work_assert() RETURNS void LANGUAGE sql AS $$SELECT$$;
 REVOKE INSERT,UPDATE,DELETE ON cart_items,user_place_saves FROM PUBLIC,anon,authenticated;
 ''')
 foundations=(ROOT/'supabase/migrations/20261103120000_find_foundations.sql').read_text()
 for name in ['find_catalog_survivor','find_cart_put','find_cart_remove']:
  start=foundations.index('CREATE FUNCTION public.'+name+'(');end=foundations.index('$$;',start)+3
  sql(foundations[start:end])
 sql((ROOT/'supabase/migrations/20261117120000_public_stash.sql').read_text())
 sql((ROOT/'supabase/migrations/20261117140000_public_stash_conflict_transport.sql').read_text())
 sql((ROOT/'supabase/migrations/20261223010000_public_stash_first_name.sql').read_text())
 sql((ROOT/'backend/scripts/sql/public_stash_checks.sql').read_text())
 sql("""CREATE TABLE product_clicks(id uuid PRIMARY KEY,event_id uuid UNIQUE,user_id uuid,created_at timestamptz);
 CREATE TABLE collections(id uuid PRIMARY KEY,creator_id uuid,status text,visibility text,moderation_state text,deleted_at timestamptz);
 CREATE TABLE collection_product_tags(id uuid,collection_id uuid,catalog_product_id uuid,discovered_product_id uuid);
 CREATE FUNCTION engagement_commit(p_fact jsonb) RETURNS jsonb LANGUAGE sql AS $$SELECT p_fact$$;
 """)
 sql((ROOT/'supabase/migrations/20260807120000_engagement_domain.sql').read_text())
 sql((ROOT/'supabase/migrations/20261027130000_behavioral_measurement.sql').read_text())
 sql((ROOT/'supabase/migrations/20261117130000_public_stash_measurement.sql').read_text())
 sql((ROOT/'backend/scripts/sql/public_stash_measurement_checks.sql').read_text())
 # Separate real transactions must serialize rather than resurrect an unsaved selection.
 sql("UPDATE cart_items SET removed_at=NULL WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';")
 def race(q):
  try:sql(q);return True
  except subprocess.CalledProcessError:return False
 with concurrent.futures.ThreadPoolExecutor(2) as pool:
  results=list(pool.map(race,["SELECT public_stash_publish('11111111-1111-4111-8111-111111111111','product','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true,(SELECT publication_version FROM cart_items WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));", "SELECT find_cart_remove('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',NULL);"]))
 sql("DO $$ BEGIN IF EXISTS(SELECT 1 FROM cart_items WHERE removed_at IS NOT NULL AND published_at IS NOT NULL) THEN RAISE EXCEPTION 'Race resurrected publication';END IF;END $$;")
 if not results[1]:raise AssertionError('Concurrent unsave failed')
 # Even an already-unpublished desired state is an explicit, versioned decision.
 sql("UPDATE cart_items SET removed_at=NULL WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';")
 initial=int(sql("SELECT publication_version FROM cart_items WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';").strip())
 with concurrent.futures.ThreadPoolExecutor(2) as pool:
  decisions=list(pool.map(race,[f"SELECT public_stash_publish('11111111-1111-4111-8111-111111111111','product','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',{decision},{initial});" for decision in ['true','false']]))
 if sum(decisions)!=1:raise AssertionError('Conflicting publication versions did not serialize')
 final=int(sql("SELECT publication_version FROM cart_items WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';").strip())
 if final!=initial+1:raise AssertionError('Explicit decision did not advance version')

 sql((ROOT/'supabase/migrations/20261210030000_public_photo_admission.sql').read_text())
 def photo(client):
  return sql(f"set role service_role;select public_photo_admit(repeat('{client}',64))").strip()=='t'
 with concurrent.futures.ThreadPoolExecutor(10) as pool:
  assert sum(pool.map(photo,['a']*20))==6
  assert sum(pool.map(photo,list('bcdef012345')*6))==54
 assert not photo('9')
 assert sql("select count(*) from public_photo_admissions").strip()=='60'
 sql("update public_photo_admissions set admitted_at=now()-interval '61 seconds'")
 assert photo('a')
 assert sql("select has_function_privilege('anon','public_photo_admit(text)','EXECUTE')").strip()=='f'
 print('PASS concurrent cross-client paid photo limits, expiry and service-only access')
 sql((ROOT/'supabase/migrations/20261210040000_source_place_previews.sql').read_text())
 sql('''do $$ declare owner uuid:='11111111-1111-4111-8111-111111111111'; imp uuid:=gen_random_uuid();
   mention uuid:=gen_random_uuid(); save uuid:='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 begin
   insert into user_imports(id,user_id) values(imp,owner);
   update user_place_saves set removed_at=null where id=save;
   insert into user_place_save_sources(save_id,user_id,content_source_place_id,user_import_id)
     values(save,owner,mention,imp);
   insert into user_place_save_sources(save_id,user_id,content_source_place_id,user_import_id)
     select save,owner,gen_random_uuid(),gen_random_uuid() from generate_series(1,10000);
   if find_source_preview_save_ids(owner,imp,array[mention])<>array[save] then raise exception 'missing tied save';end if;
   if cardinality(find_source_preview_save_ids(gen_random_uuid(),imp,array[mention]))<>0 then raise exception 'owner scope';end if;
   update user_imports set hidden_at=now() where id=imp;
   if cardinality(find_source_preview_save_ids(owner,imp,array[mention]))<>0 then raise exception 'hidden import';end if;
 end $$;''')
 print('PASS source-page selection with 10000 unrelated ties, hidden source and wrong account')
 if '--with-pool-burst' in sys.argv:
  finops=Path(sys.argv[-1])
  assert finops.parent==Path('/tmp') and finops.name.startswith('finops-')
  sql("""update public_stashes set visibility='public' where user_id='11111111-1111-4111-8111-111111111111';
    alter table collections add column feed_eligible boolean default true;
    create table videos(id uuid primary key,collection_id uuid,created_at timestamptz default now());
    alter table videos enable row level security;
    insert into collections(id,status,visibility,moderation_state) values
      ('00000000-0000-4000-8000-000000000007','published','public','clear');
    insert into videos(id,collection_id) select gen_random_uuid(),'00000000-0000-4000-8000-000000000007'
      from generate_series(1,100);""")
  sql((ROOT/'supabase/migrations/20261106120000_watch_feed_visibility.sql').read_text())
  socket=finops/'pool-test.sock'
  server=subprocess.Popen(['redis-server','--port','0','--unixsocket',str(socket),'--dir',str(finops),
      '--save','','--appendonly','no'],stdout=subprocess.DEVNULL)
  try:
   for _ in range(100):
    if socket.exists():break
    time.sleep(.03)
   subprocess.run(['node','--import','tsx','scripts/merchantRefreshCheck.ts',str(socket)],
                  cwd=ROOT/'backend',timeout=15,check=True)
   subprocess.run(['node','--import','tsx','scripts/fleetBurstCheck.ts',str(socket),str(work),port,str(finops)],
                  cwd=ROOT/'backend',timeout=90,check=True)
  finally:
   server.terminate()
   server.wait(timeout=10)

 sql((ROOT/'supabase/migrations/20261210060000_public_stash_summary.sql').read_text())
 sql('''do $$ declare stash uuid; begin
    update public_stashes set visibility='public' where user_id='11111111-1111-4111-8111-111111111111' returning public_id into stash;
    if public_stash_summary(stash)->'counts' is distinct from public_stash_read(stash)->'counts' then raise exception 'incorrect public counts'; end if;
    update public_stashes set visibility='private' where public_id=stash;
    begin perform public_stash_summary(stash);raise exception 'unpublished metadata leaked';exception when no_data_found then null;end;
 end $$;''')
 from searchOutboxChecks import check_search_outbox
 check_search_outbox(sql,ROOT/'supabase/migrations')
 if '--search-recovery' in sys.argv:
  endpoint=sys.argv[sys.argv.index('--search-recovery')+1]
  subprocess.run(['node','--import','tsx','scripts/findSearchRecovery.ts',str(work),port,endpoint],
    cwd=ROOT/'backend',check=True,timeout=180)
 print('Public Stash SQL: privacy, grants, explicit selection, unsave, restore, direct Place save, version conflict, soft deletion and concurrent unsave checks passed.')
 sql((ROOT/'backend/scripts/sql/private_stash_page_checks.sql').read_text())
 sql((ROOT/'supabase/migrations/20261210100000_private_stash_pages.sql').read_text())
 print(sql((ROOT/'backend/scripts/sql/private_stash_page_benchmark.sql').read_text()).strip())
 sql((ROOT/'supabase/migrations/20261210110000_place_page_partitions.sql').read_text())
 print(sql((ROOT/'backend/scripts/sql/stash_place_window_checks.sql').read_text()).strip())
 if '--stash-search' in sys.argv:
  sql("ALTER TABLE catalog_products ADD COLUMN model text, ADD COLUMN metadata jsonb DEFAULT '{}'")
  sql((ROOT/'supabase/migrations/20261210200000_stash_place_category_index.sql').read_text())
  sql((ROOT/'supabase/migrations/20261215120000_private_stash_search.sql').read_text())
  sql((ROOT/'backend/scripts/sql/stash_search_checks.sql').read_text())
  from stashSearchBenchmark import benchmark
  benchmark(sql,ROOT,work,port)
 if '--place-scale' in sys.argv:
  from placeWindowScale import check
  check(sql,ROOT)
  sql((ROOT/'supabase/migrations/20261210200000_stash_place_category_index.sql').read_text())
  subprocess.run(['node','--import','tsx','scripts/placeFacetScale.ts',str(work),port,'70000000-0000-4000-8000-000000000001'],
    cwd=ROOT/'backend',check=True)
 # This fixture owns the cart/Places schema. Use the actual release migration
 # definitions for capability checking; history execution is in the Find fixture.
 sql((ROOT/'supabase/migrations/20261210140000_first_public_release_ready.sql').read_text())
 assert sql('set role service_role; select first_public_release_ready()').strip()=='f'
 sql("ALTER TABLE collection_product_tags ADD COLUMN selection_source text; ALTER TABLE content_source_products ADD COLUMN attachment_source text;")
 sql((ROOT/'supabase/migrations/20260928160000_brand_campaigns.sql').read_text())
 sql((ROOT/'supabase/migrations/20261210130000_creator_library_conversion.sql').read_text())
 history=(ROOT/'supabase/migrations/20261210120000_find_outcome_batch_projection.sql').read_text()
 definition=history[history.index('CREATE FUNCTION public.find_membership_facts'):history.index('REVOKE ALL')]
 sql('SET check_function_bodies=off; '+definition)
 assert sql('set role service_role; select first_public_release_ready()').strip()=='t'
 assert sql("select has_function_privilege('authenticated','first_public_release_ready()','execute')").strip()=='f'
 assert sql("begin; revoke execute on function stash_product_facets(uuid) from service_role; set role service_role; select first_public_release_ready(); rollback;").strip()=='f'
 assert sql("begin; alter table collection_product_tags disable trigger check_collection_campaign_attachment; set role service_role; select first_public_release_ready(); rollback;").strip()=='f'
 print('PASS mixed release schema, missing RPC grant and disabled campaign guard keep candidate unready')
 if '--restore-drill' in sys.argv:
  from restoreDrill import verify_restore
  verify_restore(work,port,['cart_items','user_place_saves','private_product_findings'],[
   "select has_table_privilege('anon','cart_items','select'),has_function_privilege('authenticated','public_stash_summary(uuid)','execute')",
   "select count(*) from cart_items where removed_at is null and published_at is not null",
   "select count(*) from user_place_saves where removed_at is null and published_at is not null"
  ])
 if '--public-read-burst' in sys.argv:
  import math
  owner='11111111-1111-4111-8111-111111111111'
  sql(f"update users set account_status='ACTIVE',deleted_at=NULL where id='{owner}'; update public_stashes set visibility='public' where user_id='{owner}'")
  public_id=sql(f"select public_id from public_stashes where user_id='{owner}'").strip()
  # These are concurrent PostgreSQL clients, independent of the HTTP/ingress check.
  query=f"select public_stash_read('{public_id}');"
  assert sql(query).strip().startswith('{')
  script=work/'read.sql';script.write_text('SET ROLE service_role;\n'+query+'\n')
  prefix=str(work/'read-burst')
  result=command(['pgbench','-n','-M','prepared','-c','32','-j','4','-t','32','-f',str(script),'-l',
     '--log-prefix='+prefix,'-h',str(work),'-p',port,'-U','postgres','postgres'],capture_output=True)
  samples=sorted(int(line.split()[2]) for log in work.glob('read-burst.*') for line in log.read_text().splitlines())
  assert len(samples)==1024, result.stdout
  print(f'PASS Public Stash read RPC: 1024 transactions, 32 local clients; p95={samples[math.ceil(len(samples)*.95)-1]/1000:.1f} ms; p99={samples[math.ceil(len(samples)*.99)-1]/1000:.1f} ms')
 if '--failover-drill' in sys.argv:
  from restoreDrill import verify_failover
  owner='11111111-1111-4111-8111-111111111111'
  sql(f"update users set account_status='ACTIVE',deleted_at=NULL where id='{owner}'; update public_stashes set visibility='public' where user_id='{owner}'")
  revoke=f"select public_stash_visibility('{owner}','private',(select version from public_stashes where user_id='{owner}'))"
  visibility=f"select visibility,public_stash_visible_owner(public_id,NULL) is null from public_stashes where user_id='{owner}'"
  assert sql(visibility).strip()=='public|f'
  verify_failover(work,port,['pg_ctl','-D',str(work/'data')],revoke,visibility)
except subprocess.CalledProcessError as e:
 print(e.stdout or '');print(e.stderr or '');raise
finally:
 subprocess.run(['pg_ctl','-D',str(work/'data'),'stop','-m','immediate'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 shutil.rmtree(work)
