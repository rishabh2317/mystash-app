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
