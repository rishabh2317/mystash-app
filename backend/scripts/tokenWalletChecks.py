"""Wallet checks executed inside the FinOps fixture's disposable PostgreSQL cluster."""
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

def check_wallet(sql, migrations, user):
    sql("""
    alter table share_acceptance_receipts add column dispatch_after timestamptz default now(),
      add column payload_digest text, add column dispatch_lease uuid, add column dispatch_pending boolean default true;
    create table content_sources(id uuid,processing_status text,media_kind text);
    """)
    sql((migrations/'20261209110000_token_wallet.sql').read_text())
    policy=sql(f"""insert into token_policies(allowance,allowance_usd_micros,refill_seconds,find_quote,create_quote,cache_fee,actor)
      values(100000,100000,86400,60000,50000,0,'{user}') returning version""")
    sql(f"select token_enroll('{user}',{policy},'enforce','{user}')")
    def admit(job):
        sql(f"insert into finops_operations(id,user_id,kind,action) values('{job}','{user}','find','extract')")
    a,b=str(uuid4()),str(uuid4())
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(admit,[a,b]))
    active=sql("select id from token_jobs where state='reserved'")
    held=b if active==a else a
    def balance():
        return sql(f"select daily||'/'||extra from token_wallets where user_id='{user}'")
    sql("create table if not exists content_source_import_progress(content_source_id uuid primary key)")
    sql((migrations/'20261228120000_find_video_coverage.sql').read_text())
    assert sql("select has_function_privilege('authenticated','find_video_remaining_micros(uuid)','execute')")=='f'
    remaining=f"select find_video_remaining_micros('{active}')"
    assert sql(remaining)=='60000'
    assert sql(f"select find_video_remaining_micros('{held}')")=='0'
    sql(f"insert into finops_events(id,operation_id,provider,stage,state,billing_scope) values(gen_random_uuid(),'{active}','local','find_speech','observed','default')")
    assert sql(remaining)=='60000'
    assert balance()=='40000/0'
    assert sql(f"select token_reserve('{held}',true)")=='held'
    key=uuid4()
    grant=f"select token_topup('{user}',30000,'{key}','{user}','pilot grant')"
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(sql,[grant,grant]))
    assert balance()=='40000/30000'
    assert sql(f"select state from token_jobs where id='{held}'")=='held'
    for _ in range(2):
        assert sql(f"select token_reserve('{held}',true)")=='reserved'
    assert balance()=='0/10000'
    # Verified cost of one search at the USD-only fixture policy: $0.0096 / $0.10 * 100000 = 9600.
    sql(f"""insert into finops_events(id,operation_id,provider,stage,state,billing_scope,units,started_at)
      values(gen_random_uuid(),'{active}','places','venue_search','observed','default','{{"2DB9-E41E-AC2A":1}}','2026-12-08 01:00Z');
      update finops_operations set outcome='empty',outcome_at=now() where id='{active}'""")
    assert sql(remaining)=='50400'
    with ThreadPoolExecutor(2) as pool:
        assert list(pool.map(sql,[f"select token_finish('{active}')"]*2))==['settled','settled']
    assert balance()=='50400/10000'
    # An old reservation's unused daily allocation must not carry across a refill.
    sql(f"update token_wallets set next_refill=now()-interval '1 minute' where user_id='{user}'")
    sql(f"select token_refresh('{user}')")
    sql(f"update token_jobs set expires_at=now()-interval '1 minute' where id='{held}'")
    sql("select token_sweep()")
    assert balance()=='100000/30000'
    assert sql(f"select charged=0 and state='released' from token_jobs where id='{held}'")=='t'
    job=str(uuid4())
    admit(job)
    sql(f"""insert into finops_events(id,operation_id,provider,stage,state,billing_scope,units,started_at)
      values(gen_random_uuid(),'{job}','places','venue_search','observed','default','{{"2DB9-E41E-AC2A":100}}','2026-12-08 01:00Z');
      update finops_operations set outcome='partial',outcome_at=now() where id='{job}';
      select token_finish('{job}')""")
    assert sql(f"select charged=quote from token_jobs where id='{job}'")=='t'
    assert sql(f"select sum(daily_delta)||'/'||sum(extra_delta) from token_entries where user_id='{user}'")==balance()
    assert sql("select has_function_privilege('authenticated','token_topup(uuid,bigint,uuid,uuid,text)','execute')")=='f'
    sql((migrations/'20261214010000_token_activity.sql').read_text())
    def activity(group='all', before='NULL', size=50, owner=user):
        return f"token_activity_page('{owner}','{group}',{before},{size})"
    assert sql(f"select sum(amount) from {activity()}")==str(sum(map(int,balance().split('/'))))
    first=sql(f"select id from {activity(size=2)}").splitlines()
    older=sql(f"select id from {activity(before=first[-1])}").splitlines()
    assert first+older==sql(f"select id from {activity()}").splitlines()
    assert sql(f"select bool_and(recharge) from {activity('recharges')}")=='t'
    assert sql(f"select bool_and(not recharge) from {activity('finds')}")=='t'
    assert sql(f"select count(*) from {activity(owner=uuid4())}")=='0'
    assert sql("select has_function_privilege('authenticated','token_activity_page(uuid,text,bigint,integer)','execute')")=='f'
    pilot=uuid4()
    sql(f"insert into auth.users values('{pilot}'); select token_enroll('{pilot}',{policy},'shadow','{user}')")
    sql(f"select token_topup('{pilot}',123,'{uuid4()}','{user}','retained grant')")
    assert sql(f"select count(*) from {activity(owner=pilot)}")=='0'
    sql(f"select token_enroll('{pilot}',{policy},'enforce','{user}')")
    assert sql(f"select title||'/'||amount from {activity(owner=pilot)}")=='Starting balance/100123'
    print('PASS token activity reconciles with available balance, filters before pagination and isolates accounts')
    # A settled operation rejects even a fresh remote attempt. Its costs cannot continue silently.
    sql(f"""do $$ begin
        begin
          insert into finops_events(id,operation_id,provider,stage,billing_scope) values(gen_random_uuid(),'{job}','places','venue_search','default');
          raise exception 'unexpected_dispatch';
        exception when raise_exception then if sqlerrm<>'token_dispatch_held' then raise; end if;end;
      end $$""")
    # Failed work loses no Tokens and replays cannot duplicate a debit.
    failed=str(uuid4())
    sql(f"select token_topup('{user}',100000,'{uuid4()}','{user}','failure fixture')")
    admit(failed)
    sql(f"""update finops_operations set outcome='failed',outcome_at=now() where id='{failed}';
        select token_finish('{failed}')""")
    assert sql(f"select charged=0 and state='released' from token_jobs where id='{failed}'")=='t'
    # Grant request IDs cannot be reused with different amounts.
    sql(f"""do $$ begin
        begin perform token_topup('{user}',1,'{key}','{user}','pilot grant');raise exception 'unexpected_grant';
        exception when raise_exception then if sqlerrm<>'topup replay conflict' then raise;end if;end;
      end $$""")
    # Verify actual pilot defaults, version pinning and presentation exclusion.
    import json
    defaults=json.loads((migrations.parents[1]/'backend/config/mystash-tokens.json').read_text())
    assert defaults['allowanceValueUsdMicros']==86436 and defaults['findQuoteTokens']==defaults['createQuoteTokens']==11250
    version=sql(f"""insert into token_policies(allowance,allowance_usd_micros,refill_seconds,find_quote,create_quote,actor)
      values(100000,86436,86400,11250,11250,'{user}') returning version""")
    sql(f"select token_enroll('{user}',{version},'enforce','{user}')")
    task,child,photo=map(str,[uuid4(),uuid4(),uuid4()])
    sql(f"""insert into finops_operations(id,user_id,kind,action) values('{task}','{user}','create','automatic');
      insert into finops_operations(id,parent_id,kind,action) values('{child}','{task}','background','enrich'),
        ('{photo}','{task}','presentation','place_photo');
      insert into finops_events(id,operation_id,provider,stage,state,billing_scope,units,started_at)
      select gen_random_uuid(),op,'places','venue_search','observed','default','{{"2DB9-E41E-AC2A":1}}','2026-12-08 01:00Z'
      from unnest(array['{child}'::uuid,'{photo}'::uuid]) op;
      update finops_operations set outcome='published',outcome_at=now() where id='{task}';
      select token_enroll('{user}',{policy},'enforce','{user}');
      select token_finish('{task}')""")
    assert sql(f"select charged=ceil(0.0096*100000/0.086436) and quote=11250 from token_jobs where id='{task}'")=='t'
    assert sql(f"select sum(daily_delta)||'/'||sum(extra_delta) from token_entries where user_id='{user}'")==balance()
    sql((migrations/'20261209120000_token_dispatch_safety.sql').read_text())
    delayed,marker=map(str,[uuid4(),uuid4()])
    admit(delayed)
    assert sql(f"select token_open_child('{marker}','{delayed}','product-resolve','draft')")=='t'
    sql(f"""update finops_operations set outcome='empty',outcome_at=now()-interval '3 hours' where id='{delayed}';
      update token_jobs set expires_at=now()-interval '1 hour' where id='{delayed}';
      select token_sweep()""")
    assert sql(f"select state from token_jobs where id='{delayed}'")=='reserved'
    sql(f"""insert into finops_events(id,operation_id,provider,stage,state,billing_scope,units,started_at)
        values(gen_random_uuid(),'{delayed}','places','venue_search','observed','default','{{"2DB9-E41E-AC2A":1}}','2026-12-08 01:00Z');
        update token_child_work set finished_at=now() where id='{marker}'""")
    assert sql(f"select token_finish('{delayed}')")=='settled'
    assert sql(f"select charged from token_jobs where id='{delayed}'")=='9600'
    claim=f"select create_action_claim('{user}','retry-key','body',gen_random_uuid(),false)->>'state'"
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(sql,[claim,claim]))==['new','pending']
    sql("update create_action_receipts set status=201,response='{}' where request_key='retry-key'")
    assert sql(claim)=='replay'
    assert sql(claim.replace("'body'","'other'"))=='conflict'
    assert sql("select has_function_privilege('authenticated','token_open_child(uuid,uuid,text,text)','execute')")=='f'
    print('PASS delayed child beyond expiry; concurrent Create claim, mismatch, and replay')
    print('PASS USD pilot defaults, pinned Create policy, child expense and public photo exclusion')
    print('PASS wallet concurrency, top-up replay, held-share retry, empty settlement, quote cap, refill, crash release and ledger reconciliation')

    # Exercise the actual migration, wallet triggers and dispatch transactions.
    sql("alter table ingest_requests add primary key(id), add column updated_at timestamptz default now(), add column created_at timestamptz default now(), add column source_url text, add column video_title text, add column thumbnail text, add column stash_score numeric, alter column id set default gen_random_uuid()")
    sql((migrations/'20261210000000_create_dispatch.sql').read_text())
    # Upgrade with pre-existing grants, settled jobs and a live wallet.
    sql((migrations/'20261210010000_token_settlement.sql').read_text())
    from tokenSettlementChecks import check_settlement
    check_settlement(sql,user)
    op, trace, collection, runner = map(str, [uuid4() for _ in range(4)])
    sql(f"select token_topup('{user}',100000,'{uuid4()}','{user}','dispatch fixture')")
    sql(f"insert into ingest_requests(id,user_id,platform,status) values('{op}','{user}','youtube','processing')")
    accept=f"select create_dispatch_admit('{op}','{trace}','{collection}',false,true)"
    with ThreadPoolExecutor(2) as pool:
        gens=list(pool.map(sql,[accept,accept]))
    gen=gens[0]
    assert gen==gens[1] and sql(f"select collection_id from ingest_requests where id='{op}'")==collection
    assert sql(f"select count(*) from token_child_work where job_id='{op}'")=='1'
    # Lost relay, lost Redis data and a delayed add all replay the same generation.
    assert sql("select generation from create_dispatch_due()")==gen
    assert sql("select count(*) from create_dispatch_due()")=='0'
    sql("update create_dispatch set next_delivery=now()")
    assert sql("select generation from create_dispatch_due()")==gen
    claim=f"select create_dispatch_start('{op}','{gen}','{runner}',0)"
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(sql,[claim,claim]))==['f','t']
    assert sql(f"select create_dispatch_end('{op}','{gen}',gen_random_uuid(),true)")=='stale'
    assert sql(f"select create_dispatch_end('{op}','{gen}','{runner}',true)")=='pending'
    assert sql(claim)=='f'
    assert sql(claim.replace(',0)',',1)'))=='t'
    sql("update create_dispatch set updated_at=now()-interval '6 minutes'")
    assert sql("select create_dispatch_expired()")==op
    assert sql(claim.replace(',0)',',2)'))=='f'
    sql(f"update ingest_requests set status='ready_for_review' where id='{op}'")
    assert sql(f"select create_dispatch_end('{op}','{gen}','{runner}',false)")=='complete'
    assert sql(f"select finished_at is not null from token_child_work where job_id='{op}'")=='t'
    assert sql(accept)==gen
    for _ in range(2):
        sql(f"select token_finish('{op}')")
    assert sql(f"select count(*) from token_entries where operation_id='{op}' and reason='reservation'")=='1'
    assert sql("select has_function_privilege('authenticated','create_dispatch_due()','execute')")=='f'
    print('PASS transactional Create link and dispatch, concurrent admission/claim, relay loss, stale execution, bounded replay and single wallet reservation')

    import json
    setup_trace=str(uuid4())
    def prepare(trace):
        return json.loads(sql(f"select create_dispatch_prepare('{user}','fixture','fixture','youtube','title',null,'{trace}')"))
    with ThreadPoolExecutor(2) as pool:
        replies=list(pool.map(prepare,[setup_trace,setup_trace]))
    assert sum(r.get('busy',False) for r in replies)==1
    setup=next(r['id'] for r in replies if 'id' in r)
    sql(f"update create_dispatch set updated_at=now()-interval '3 minutes' where ingest_id='{setup}'")
    newer=str(uuid4())
    assert prepare(newer)=={'id':setup,'existing':False}
    accept_setup=f"select create_dispatch_admit('{setup}','{newer}','{uuid4()}',false,true)"
    assert sql(accept_setup)
    assert prepare(str(uuid4()))['id']==setup
    assert sql("select count(*) from ingest_requests where source_url='fixture'")=='1'
    print('PASS legacy URL concurrency, abandoned setup recovery and replay after a lost success response')
    # A whole retry generation cannot exceed the existing three attempts, even
    # if Redis forgets its counters. A callback from an old generation is inert.
    g=sql(f"select generation from create_dispatch where ingest_id='{setup}'")
    for n in range(3):
        args=f"'{setup}','{g}','{runner}'"
        assert sql(f"select create_dispatch_start({args},{n})")=='t'
        assert sql(f"select create_dispatch_end({args},true)")==('complete' if n==2 else 'pending')
    assert sql(f"select status from ingest_requests where id='{setup}'")=='failed'
    # Retry immediately, before the settlement sweeper observes the prior failure.
    again=sql(f"select create_dispatch_admit('{setup}','{newer}',null,true,true)")
    assert again and again!=g
    assert sql(f"select create_dispatch_start('{setup}','{g}','{runner}',3)")=='f'
    print('PASS durable execution retry budget and stale-generation fence')

    import sys
    if '--with-create-redis' in sys.argv:
        import subprocess
        import time
        from pathlib import Path
        socket_dir=sql("show unix_socket_directories")
        assert socket_dir.startswith('/tmp/finops-')
        socket=Path(socket_dir)/'redis.sock'
        backend=migrations.parents[1]/'backend'
        sql("create table create_dispatch_fixture_runs(id uuid primary key)")
        for phase in ['enqueue','consume']:
            server=subprocess.Popen(['redis-server','--port','0','--unixsocket',str(socket),
                '--dir',socket_dir,'--save','','--appendonly','no'],stdout=subprocess.DEVNULL)
            try:
                for _ in range(100):
                    if socket.exists(): break
                    time.sleep(.05)
                if phase=='consume':
                    # The first Redis and producer are gone. Only the committed outbox remains.
                    assert subprocess.check_output(['redis-cli','-s',str(socket),'dbsize'],text=True).strip()=='0'
                    sql(f"update create_dispatch set next_delivery=now() where ingest_id='{setup}'")
                subprocess.run(['node','--import','tsx','scripts/createDispatchRedisCheck.ts',
                    socket_dir,setup,again,phase],cwd=backend,check=True,timeout=30)
            finally:
                server.terminate()
                server.wait(timeout=10)
        assert sql(f"select state from create_dispatch where ingest_id='{setup}'")=='complete'
        print('PASS actual Redis loss and producer restart, recovered BullMQ delivery and single executor completion')

    # Simulate the HTTP process exiting after durable collection admission but
    # before the response receipt was written. A replay must reuse its ingest.
    receipt,collection_trace,linked=map(str,[uuid4(),uuid4(),uuid4()])
    assert sql(f"select create_action_claim('{user}','collection-fixture','hash','{receipt}',false)->>'state'")=='new'
    prepare_collection=f"select create_dispatch_prepare('{user}','fixture','fixture','youtube','title',null,'{collection_trace}','{receipt}')"
    assert json.loads(sql(prepare_collection))=={'id':receipt,'existing':False}
    assert json.loads(sql(prepare_collection))=={'busy':True}
    assert sql(f"select create_dispatch_admit('{receipt}','{collection_trace}','{linked}',false,true)")
    replay=json.loads(sql(prepare_collection))
    assert replay['existing'] and replay['id']==receipt and replay['collection_id']==linked
    assert sql(f"select count(*) from token_child_work where job_id='{receipt}'")=='1'
    print('PASS collection action receipt recovers the committed collection without a second ingest')
