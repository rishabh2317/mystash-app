"""Exercise real settlement transactions on independent scratch PostgreSQL connections."""
import json
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4


def check_settlement(sql, actor):
    user = uuid4()
    sql(f"insert into auth.users values('{user}')")
    policy = sql(f"""insert into token_policies(allowance,allowance_usd_micros,refill_seconds,
        find_quote,create_quote,actor) values(10000,10000,86400,8000,8000,'{actor}') returning version""")
    sql(f"select token_enroll('{user}',{policy},'enforce','{actor}')")

    def race(*statements):
        barrier = Barrier(len(statements))

        def execute(statement):
            barrier.wait(timeout=10)
            return sql(statement)

        with ThreadPoolExecutor(len(statements)) as pool:
            return list(pool.map(execute, statements))

    def admission(job):
        return f"insert into finops_operations(id,user_id,kind,action) values('{job}','{user}','find','extract')"

    def receipt(job, state='observed', units=1, started="'2026-12-08 01:00Z'"):
        return sql(f"""insert into finops_events(id,operation_id,provider,stage,state,billing_scope,units,started_at)
            values(gen_random_uuid(),'{job}','serper','search','{state}','default','{{"query":{units}}}',{started})
            returning id""")

    def outcome(job, result):
        sql(f"update finops_operations set outcome='{result}',outcome_at=now() where id='{job}'")

    def finish(job):
        return f"select token_finish('{job}')"

    def balance(expected):
        assert sql(f"""select daily||'/'||extra from token_wallets where user_id='{user}'""") == expected
        assert sql(f"""select sum(daily_delta)||'/'||sum(extra_delta) from token_entries
            where user_id='{user}'""") == expected

    a, b = uuid4(), uuid4()
    race(admission(a), admission(b))
    held = sql(f"select id from token_jobs where user_id='{user}' and state='held'")
    active = b if str(a) == held else a
    balance('2000/0')
    key = uuid4()
    grant = f"select token_topup('{user}',7000,'{key}','{actor}','synthetic test')"
    race(grant, grant, grant)
    retry = f"select token_reserve('{held}',true)"
    assert race(retry, retry) == ['reserved', 'reserved']
    balance('0/1000')
    receipt(held)
    late = receipt(held, 'pending')
    outcome(held, 'empty')
    assert sql(finish(held)) == 'reserved'
    sql(f"""update token_wallets set next_refill=now()-interval '1 minute' where user_id='{user}';
        update token_jobs set expires_at=now()-interval '1 minute' where id='{held}'""")
    result = race(finish(held), finish(held), grant, f"select token_refresh('{user}')")
    assert result[:2] == ['settled', 'settled']
    balance('10000/7000')
    assert sql(f"""select charged from token_jobs where id='{held}'""") == '1000'
    assert sql(f"""select count(*)=1 and bool_and(e.verified_usd=.001 and e.unresolved_receipts=1
        and r.reason='reservation' and r.operation_id=e.operation_id)
        from token_entries e join token_entries r on r.id=e.reservation_entry_id
        where e.operation_id='{held}'""") == 't'
    sql(f"update finops_events set state='observed' where id='{late}'")
    assert sql(f"select sum(known_usd)=.002 from finops_attempt_costs where operation_id='{held}'") == 't'
    assert sql(finish(held)) == 'settled'
    balance('10000/7000')

    # Failure releases the prior attempt. Only receipts from the new attempt count.
    receipt(active, units=9)
    outcome(active, 'failed')
    assert sql(finish(active)) == 'released'
    retry = f"select token_reserve('{active}',true)"
    assert race(retry,retry) == ['reserved','reserved']
    # Use a scratch-only effective price even if the test clock predates pilot pricing.
    sql("insert into finops_prices values('default','serper','','query','2000-01-01',.001)")
    receipt(active, units=20, started='clock_timestamp()')
    outcome(active, 'partial')
    assert race(finish(active),finish(active)) == ['settled','settled']
    assert sql(f"""select count(distinct reservation_entry_id)=2 and max(verified_usd)=.020
        from token_entries where operation_id='{active}'""") == 't'
    assert sql(f"select charged=quote from token_jobs where id='{active}'") == 't'
    balance('2000/7000')

    cache = uuid4()
    sql(admission(cache))
    sql(f"""insert into finops_events(id,operation_id,provider,stage,state,billing_scope,counters)
        values(gen_random_uuid(),'{cache}','local','source_reuse','observed','default','{{"ready":1}}')""")
    outcome(cache,'found')
    assert sql(finish(cache)) == 'released'
    balance('2000/7000')

    # A receipt recovered before expiry is charged, using the pinned partial-result policy.
    timely = uuid4()
    sql(admission(timely))
    delayed = receipt(timely,'pending')
    outcome(timely,'partial')
    assert sql(finish(timely)) == 'reserved'
    sql(f"update finops_events set state='observed' where id='{delayed}'")
    assert sql(finish(timely)) == 'settled'
    balance('1000/7000')

    exempt = sql(f"""insert into token_policies(allowance,allowance_usd_micros,refill_seconds,
        find_quote,create_quote,actor,charge_empty,charge_partial)
        values(10000,10000,86400,8000,8000,'{actor}',false,false) returning version""")
    sql(f"select token_enroll('{user}',{exempt},'enforce','{actor}')")
    for result in ('empty','partial'):
        job = uuid4()
        sql(admission(job))
        receipt(job)
        outcome(job,result)
        assert sql(finish(job)) == 'released'
        balance('1000/7000')

    # Durable alert signals are aggregated without exposing users or operation IDs.
    alert_job, unattributed = uuid4(), uuid4()
    sql(admission(alert_job))
    sql(f"""update token_jobs set expires_at=now()-interval '6 minutes' where id='{alert_job}';
        insert into finops_operations(id,kind,action) values('{unattributed}','background','unattributed');
        update token_wallets set daily=daily+1 where user_id='{user}'""")
    receipt(unattributed,'pending')
    health = json.loads(sql("set role service_role; select token_check_health()"))
    assert health['overdue'] >= 1 and health['unattributed'] >= 1 and health['walletDrift'] == 1
    assert sql("select token_check_health() is null") == 't'
    sql(f"update token_wallets set daily=daily-1 where user_id='{user}'")
    race("select token_sweep()", "select token_sweep()")
    balance('1000/7000')
    for role in ('anon','authenticated'):
        assert sql(f"select has_function_privilege('{role}','token_check_health()','execute')") == 'f'
    print('PASS competing reservations, grant replay, refill and simultaneous settlement, partial receipt expiry, late receipt without rebilling, retry cutoff, quote cap, cache reuse and settlement health warnings')

    # Fill the first sweep batch with unfinished receipts, then enqueue a later
    # eligible wallet. Equal deadlines exercise the deterministic job-ID tie break.
    bulk = uuid4()
    sql(f"insert into auth.users values('{bulk}')")
    cheap = sql(f"""insert into token_policies(allowance,allowance_usd_micros,refill_seconds,
        find_quote,create_quote,actor) values(10000,10000,86400,1,1,'{actor}') returning version""")
    sql(f"""select token_enroll('{bulk}',{cheap},'enforce','{actor}');
        insert into finops_operations(id,user_id,kind,action)
          select gen_random_uuid(),'{bulk}','find','extract' from generate_series(1,101);
        insert into finops_events(id,operation_id,provider,stage,billing_scope)
          select gen_random_uuid(),id,'serper','search','default' from token_jobs where user_id='{bulk}';
        update finops_operations set outcome='empty',outcome_at=now()-interval '3 minutes' where user_id='{bulk}'""")
    last = uuid4()
    sql(admission(last))
    sql(f"""update finops_operations set outcome='empty',outcome_at=now()-interval '3 minutes' where id='{last}';
        update token_jobs set expires_at=now()+interval '2 hours' where id='{last}';
        select token_sweep()""")
    assert sql(f"select state from token_jobs where id='{last}'") == 'reserved'
    sql("select token_sweep()")
    assert sql(f"select state from token_jobs where id='{last}'") == 'released'
    balance('1000/7000')
    print('PASS recovered receipt before expiry, empty/partial policy exemptions, sweep fairness behind 101 pending jobs')
