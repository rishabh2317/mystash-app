"""Integration test using an isolated PostgreSQL cluster on a private Unix socket."""
from concurrent.futures import ThreadPoolExecutor
import json
import shutil
from pathlib import Path
import subprocess
import tempfile
import sys

ROOT = Path(__file__).resolve().parents[2]
MIGRATION = ROOT / "supabase/migrations/20261208120000_finops_metering.sql"
REPORT = ROOT / "backend/docs/finops/benchmark.sql"
USER = '00000000-0000-4000-8000-000000000001'
FIND = '00000000-0000-4000-8000-000000000002'
CREATE = '00000000-0000-4000-8000-000000000003'
RUN = '00000000-0000-4000-8000-000000000004'

with tempfile.TemporaryDirectory(prefix="finops-", dir="/tmp") as directory:
    data = str(Path(directory) / 'data')
    subprocess.run([shutil.which('initdb-17') or 'initdb', '-D', data, '-U', 'postgres', '-A', 'trust'], check=True, stdout=subprocess.DEVNULL)
    control = [shutil.which('pg_ctl-17') or 'pg_ctl', '-D', data]
    subprocess.run(control + ['-o', f"-k {directory} -c listen_addresses=''", '-l', directory+'/log', '-w', 'start'],
                   check=True, stdout=subprocess.DEVNULL)
    cmd = [shutil.which('psql-17') or 'psql', '-X', '-h', directory, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq']
    def sql(statement):
        return subprocess.check_output(cmd, input=statement, text=True).strip()
    stopped_by_drill = False
    try:
        sql("""
        create role anon; create role authenticated; create role service_role bypassrls;
        create schema auth; create table auth.users(id uuid primary key);
        create table user_imports(id uuid,user_id uuid,platform text,content_source_id uuid,capture_origin text,find_delivery_pending bool);
        create table share_acceptance_receipts(user_id uuid, capture_id uuid,import_id uuid,reply jsonb,primary key(user_id,capture_id));
        create table ingest_requests(id uuid,user_id uuid,platform text,status text,collection_id uuid);
        create function find_outcome_memberships(uuid,uuid[]) returns setof jsonb language sql as
        $$ select '{"outcome":{"category":"completed","result":"empty","savedProducts":0,"savedPlaces":0}}'::jsonb $$;
        """)
        sql(MIGRATION.read_text())
        sql(f"""
        insert into auth.users values('{USER}');
        insert into user_imports values('{FIND}','{USER}','image',null,'gallery',true);
        update user_imports set find_delivery_pending=false;
        insert into share_acceptance_receipts values('{USER}',gen_random_uuid(),'{FIND}','{{"created":true}}'),
          ('{USER}',gen_random_uuid(),'{FIND}','{{"created":false}}');
        insert into ingest_requests values('{CREATE}','{USER}','youtube','processing',null);
        update ingest_requests set status='published',collection_id=gen_random_uuid();
        set role service_role;
        insert into finops_events(id,operation_id,provider,stage,state,billing_scope,units,started_at)
        values(gen_random_uuid(),'{FIND}','places','venue_search','observed','default','{{"2DB9-E41E-AC2A":1}}','2026-12-09Z'),
              (gen_random_uuid(),'{FIND}','cloud_vision','text_detection','observed','default','{{"text_detection":2}}','2026-12-09Z'),
              (gen_random_uuid(),'{FIND}','places','photo_metadata','observed','default','{{"FAA1-1118-93BE":1}}','2026-12-09Z'),
              (gen_random_uuid(),'{CREATE}','places','venue_search','pending','default','{{}}','2026-12-09Z');
        insert into finops_benchmark_members values('{RUN}','current','{FIND}',now()),('{RUN}','current','{CREATE}',null);
        insert into finops_billing_lines values('default','fixture','2026-12-01','places','2DB9-E41E-AC2A',1,'INR',0);
        """)
        assert sql(f"select gross_usd=.0126 and attempts=3 and unresolved_attempts=0 and outcome='empty' and saved_count=0 from finops_operation_costs where id='{FIND}'") == 't'
        assert sql(f"select unresolved_attempts=1 and published_collection_id is not null from finops_operation_costs where id='{CREATE}'") == 't'
        assert sql("select count(*) from finops_operations where action='attach'") == '1'
        sql("insert into finops_prices values('default','places','','2DB9-E41E-AC2A','2026-12-08 12:00Z',1)")
        assert sql(f"select gross_usd=.0126 from finops_operation_costs where id='{FIND}'") == 't'
        for role in ('anon','authenticated'):
            assert sql(f"select has_table_privilege('{role}','finops_events','insert') or has_table_privilege('{role}','finops_operation_costs','select')") == 'f'
        report = subprocess.check_output(cmd + ['-v',f'run_id={RUN}','-v','arm=current','-v','currency=INR',
            '-v','billing_scope=default','-v','billing_month=2026-12-01','-f',str(REPORT)],text=True)
        assert 'places|2DB9-E41E-AC2A|1|1|0|0|INR|matched' in report, report
        assert 'meter_only' in report
        quality = REPORT.with_name('find-quality.sql').read_text()
        sql(f"INSERT INTO finops_benchmark_members VALUES('{RUN}','candidate','{CREATE}',now())")
        paired = subprocess.check_output(cmd + ['-v',f'run_id={RUN}'],text=True,input=quality + f"""
        INSERT INTO find_quality_review VALUES
          ('q','current','cold','{FIND}',repeat('a',64),1,1,0,0,1,1,null,1,1,0,1,0,1,100,200),
          ('q','candidate','cold','{CREATE}',repeat('a',64),1,0,0,0,0,0,null,0,0,0,0,0,0,null,250);
        """ + quality)
        assert '|cold|current|1|' in paired and '|cold|candidate|1|' in paired, paired
        sql(f"""
        alter table user_imports add primary key(id), add column hidden_at timestamptz;
        update user_imports set platform='youtube',content_source_id='{RUN}' where id='{FIND}';
        create function import_work_assert() returns void language sql as $$select$$;
        create function import_work_current(uuid,uuid) returns boolean language sql as
          $$select $1='{RUN}'::uuid and $2='{CREATE}'::uuid$$;
        """)
        sql((MIGRATION.parent/'20261208200000_find_youtube_video.sql').read_text())
        def video_step(action, rows='null'):
            return json.loads(sql(f"set role service_role; select find_youtube_video_step('{FIND}','{RUN}','{CREATE}','{action}','{rows}')"))
        with ThreadPoolExecutor(2) as pool:
            assert sorted(entry['action'] for entry in pool.map(video_step,['start','start']))==['download','replay']
        video_step('downloaded')
        assert video_step('start')['action']=='download'
        video_step('dispatch')
        assert video_step('start')=={'action':'replay','observations':None}
        video_step('finish','[]')
        assert video_step('start')=={'action':'replay','observations':[]}
        for role in ('anon','authenticated'):
            assert sql(f"select has_function_privilege('{role}','find_youtube_video_step(uuid,uuid,uuid,text,jsonb)','EXECUTE')")=='f'
        assert sql("select count(*) from finops_prices where unit like 'direct_video_input_%'")== '4'
        reconciliation = (MIGRATION.parent/'20261209100000_finops_reconcile_dec8_ist.sql').read_text()
        sql(f"""
        insert into finops_events(id,operation_id,provider,stage,state,billing_scope,requested_model,units,started_at)
        values(gen_random_uuid(),'{FIND}','openai','reasoner','observed','default','gpt-6-luna',
               '{{"cached":1333,"input":69,"output":222}}','2026-12-07 22:35Z'),
              (gen_random_uuid(),'{FIND}','places','venue_search','observed','default',null,
               '{{"2DB9-E41E-AC2A":1}}','2026-12-07 22:35Z'),
              (gen_random_uuid(),'{FIND}','gemini','direct_youtube_clip','unknown','default',null,
               '{{}}','2026-12-07 22:35Z');
        """)
        for _ in range(2):
            sql(reconciliation)
            assert sql("select sum(known_usd)=0.00973123 and count(*) filter(where complete)=2 "
                       "from finops_attempt_costs where started_at='2026-12-07 22:35Z'") == 't'
            assert sql("select net_amount from finops_billing_lines where line_key='fixture'") == '0'
        print('PASS effective-dated receipt reconciliation and replay with unknown expense preserved')
        print('PASS concurrent download admission, single dispatch and replay, service-only access and video tariffs')
        print('PASS paired quality benchmark with unresolved candidate cost')
        from tokenWalletChecks import check_wallet
        check_wallet(sql,MIGRATION.parent,USER)
        from fleetSqlChecks import check_fleet
        check_fleet(sql,MIGRATION.parent)
        from defaultWalletChecks import check_default_wallets
        check_default_wallets(sql,MIGRATION.parent,USER)
        if '--restore-drill' in sys.argv:
            from restoreDrill import verify_restore
            verify_restore(directory, sql('SHOW port'), ['token_wallets','token_entries','token_jobs','finops_events'], [
                "select has_table_privilege('authenticated','token_entries','select')",
                "select coalesce(bool_and(w.daily=e.daily and w.extra=e.extra),false) from token_wallets w join "
                "(select user_id,sum(daily_delta) daily,sum(extra_delta) extra from token_entries group by user_id) e using(user_id)"
            ])
        if '--with-pool-burst' in sys.argv:
            subprocess.run(['python3',str(ROOT/'backend/scripts/publicStashSqlScratch.py'),
                            '--with-pool-burst',directory],check=True)
        if '--failover-drill' in sys.argv:
            from restoreDrill import verify_failover
            grant = f"SELECT token_topup('{USER}',17,'77777777-bbbb-4111-8111-777777777777','{USER}','synthetic failover')"
            verify_failover(directory,sql('SHOW port'),control,grant,
                f"SELECT w.extra,(SELECT sum(extra_delta) FROM token_entries WHERE user_id=w.user_id),"
                f"(SELECT count(*) FROM token_entries WHERE user_id=w.user_id) FROM token_wallets w WHERE w.user_id='{USER}'", grant)
            stopped_by_drill = True
        print('FinOps migration, admission, snapshots, cost aggregation, permissions and benchmark SQL passed')
    finally:
        if not stopped_by_drill and subprocess.run(control + ['status'],stdout=subprocess.DEVNULL).returncode == 0:
            subprocess.run(control + ['-w','stop','-m','immediate'],check=True,stdout=subprocess.DEVNULL)
