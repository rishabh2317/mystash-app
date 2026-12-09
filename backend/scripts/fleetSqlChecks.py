"""Exercise atomic fleet admission with the existing disposable FinOps database."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4


def check_fleet(sql, migrations):
    sql((migrations/'20261210020000_fleet_provider_limits.sql').read_text())
    op = uuid4()
    sql(f"insert into finops_operations(id,kind,action) values('{op}','background','synthetic')")
    assert sql('select fleet_limits_ready()') == 'f'
    sql("""insert into fleet_provider_limits(provider,max_active,daily_attempts,daily_retries,
        daily_budget_micros,attempt_ceiling_micros) values('fixture',1,10,1,30,10);
        update fleet_provider_control set enabled=true""")

    def admit(retry, provider='fixture'):
        # Catch only expected admission failures. Every call uses its own transaction.
        return sql(f"""do $$ begin
            insert into finops_events(id,operation_id,provider,stage,billing_scope,provider_retry)
            values(gen_random_uuid(),'{op}','{provider}','fixture','default',{retry});
            perform set_config('fixture.result','ok',false);
          exception when raise_exception then perform set_config('fixture.result',sqlerrm,false);
          end $$; select current_setting('fixture.result')""")

    barrier = Barrier(8)
    def concurrent(_):
        barrier.wait()
        return admit(0)
    with ThreadPoolExecutor(8) as pool:
        results = list(pool.map(concurrent,range(8)))
    assert results.count('ok') == 1 and results.count('fleet_provider_busy') == 7
    def close():
        sql(f"update finops_events set state='unknown' where operation_id='{op}' and state='pending'")
    close()
    assert admit(1) == 'ok'
    close()
    assert admit(1) == 'fleet_provider_daily_limit'
    assert admit(0) == 'ok'
    close()
    assert admit(0) == 'fleet_provider_daily_limit'
    assert admit(0,'missing') == 'fleet_provider_unconfigured'
    assert sql("select committed_micros||'/'||attempts||'/'||retries from fleet_provider_limits") == '30/3/1'
    sql("update fleet_provider_limits set usage_day=(clock_timestamp() at time zone 'UTC')::date-1,daily_attempts=1")
    assert admit(0) == 'ok'
    close()
    assert admit(0) == 'fleet_provider_daily_limit'
    assert admit(0,'local') == 'ok'
    for role in ('anon','authenticated','service_role'):
        assert sql(f"select has_table_privilege('{role}','fleet_provider_limits','update')") == 'f'
    print('PASS concurrent provider intent admission, pending/unknown receipts, retry, UTC rollover, daily calls, spend ceiling and configuration access')
