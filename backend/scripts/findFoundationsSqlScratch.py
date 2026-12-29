#!/usr/bin/env python3
"""Find phase 1 checks in a fresh Unix-socket-only PostgreSQL. No dotenv or live services."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json
import os
import shutil
import subprocess
import tempfile
import time


def main(verify_queries=False, verify_images=False, verify_delivery=False, verify_readiness=False, verify_observations=False, verify_history_plans=False, verify_count_scale=False):
    root = Path(__file__).resolve().parents[2]
    binaries = Path('/opt/homebrew/opt/postgresql@17/bin')
    for name in ('initdb', 'pg_ctl', 'psql'):
        if not (binaries / name).is_file():
            raise SystemExit(f'Missing existing PostgreSQL tool: {name}; nothing installed.')
    env = {k: v for k, v in os.environ.items() if not k.startswith('PG')}
    work = Path(tempfile.mkdtemp(prefix='mystash-find-foundations-', dir='/private/tmp'))
    started = False

    def run(name, *args, sql=None):
        result = subprocess.run([str(binaries / name), *map(str, args)], input=sql,
                                text=True, capture_output=True, env=env, timeout=60)
        if result.returncode:
            raise RuntimeError(result.stderr[-4000:] or result.stdout[-4000:])
        return result.stdout.strip()

    try:
        run('initdb', '-D', work / 'data', '-U', 'postgres', '-A', 'trust', '--no-locale')
        run('pg_ctl', '-D', work / 'data', '-l', work / 'postgres.log', '-w', 'start',
            '-o', f"-k {work} -p 55443 -c listen_addresses='' -c unix_socket_permissions=0700")
        started = True
        connection = ('-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-h', work, '-p', '55443', '-U', 'postgres')

        def sql(text):
            return run('psql', *connection, sql=text)

        sql('''
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
GRANT USAGE ON SCHEMA public TO anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
CREATE TABLE catalog_products(id uuid PRIMARY KEY,status text NOT NULL DEFAULT 'ACTIVE',merged_into_id uuid,image_url text);
''')
        for migration in ('20260811120000_cart_domain.sql', '20260920120000_user_imports.sql',
                          '20260920140000_content_sources.sql', '20260920160000_content_source_products.sql',
                          '20260920180000_discovered_products.sql', '20260922140000_user_import_timeout.sql',
                          '20260930150000_places.sql', '20260930160000_place_pending_resolution.sql',
                          '20261028120000_user_import_result_reporting.sql', '20261028130000_places_reliability.sql'):
            sql((root / 'supabase/migrations' / migration).read_text())
        sql('''
INSERT INTO auth.users VALUES('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
INSERT INTO catalog_products(id) VALUES('33333333-3333-4333-8333-333333333333'),('44444444-4444-4444-8444-444444444444');
INSERT INTO content_sources(id,platform,external_id,canonical_url,media_kind,processing_status,pipeline_version)
 VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','youtube','fixture','https://fixture.invalid','VIDEO','READY','fixture');
INSERT INTO user_imports(id,user_id,raw_input,source_url,normalized_url,dedupe_key,content_source_id)
 VALUES('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','11111111-1111-4111-8111-111111111111','fixture','https://fixture.invalid','https://fixture.invalid','fixture','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
INSERT INTO cart_items(user_id,catalog_product_id) VALUES('11111111-1111-4111-8111-111111111111','33333333-3333-4333-8333-333333333333');
''')
        sql((root / 'supabase/migrations/20261103120000_find_foundations.sql').read_text())
        output = sql((root / 'backend/scripts/sql/find_foundations_checks.sql').read_text())
        print(output)
        user = '11111111-1111-4111-8111-111111111111'
        product = '44444444-4444-4444-8444-444444444444'
        imported = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
        source = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        attribution = json.dumps({'source_surface': 'USER_IMPORT', 'source_content_source_id': source, 'source_user_import_id': imported})
        put = f"SELECT find_cart_put('{user}','{product}',NULL,'{attribution}',true);"
        remove = f"SELECT find_cart_remove('{user}','{product}',NULL);"
        sql(f"UPDATE user_imports SET hidden_at=NULL WHERE id='{imported}';")
        with ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(sql, [put, remove]))
        sql(put)
        assert sql(f"SELECT count(*) FROM cart_items WHERE user_id='{user}' AND catalog_product_id='{product}' AND removed_at IS NULL;") == '0'
        print('PASS concurrent automatic add/remove remains removed after replay')
        # Independent replicas must not claim the same delivery or acknowledge another lease.
        sql(f"UPDATE user_imports SET stash_sync_state='pending',stash_sync_lease=NULL,stash_sync_until=NULL,stash_sync_after=now() WHERE id='{imported}';")
        with ThreadPoolExecutor(max_workers=2) as pool:
            claims = list(pool.map(sql, [f"SELECT count(*) FROM find_claim_stash_sync('{lease}');" for lease in
                                       ['66666666-6666-4666-8666-666666666666', '77777777-7777-4777-8777-777777777777']]))
        assert sorted(claims) == ['0', '1']
        print('PASS concurrent recovery claims admit exactly one owner')
        if verify_queries:
            # Metadata columns from the existing creator-library schema; unrelated tables stay stubbed.
            sql('ALTER TABLE content_sources ADD COLUMN title text, ADD COLUMN thumbnail_url text;')
            for migration in ('20261102120000_share_acceptance.sql', '20261102130000_share_intent.sql', '20261102140000_share_reviews.sql', '20261103130000_find_queries.sql'):
                sql((root / 'supabase/migrations' / migration).read_text())
            print(sql((root / 'backend/scripts/sql/find_queries_checks.sql').read_text()))


            sql((root / 'supabase/migrations/20261111170000_find_useful_completion.sql').read_text())
            corpus = subprocess.run(['node', '--import', './backend/node_modules/tsx/dist/loader.mjs',
                                     'backend/src/user-import/find/outcomeParityFixtures.ts'], cwd=root, text=True,
                                    capture_output=True, check=True, timeout=30).stdout
            mismatch = sql("SELECT count(*) FROM jsonb_array_elements($fixtures$" + corpus + "$fixtures$::jsonb) c WHERE find_project_outcome(c->'row',(c->>'now')::timestamptz) IS DISTINCT FROM c->'expected';")
            assert mismatch == '0', f'Outcome parity mismatches: {mismatch}'
            print(f'PASS {len(json.loads(corpus))} SQL/reference outcome parity cases')
            owner = '55555555-5555-4555-8555-555555555555'
            imported = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
            source = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
            product_row = sql(f"SELECT id FROM content_source_products WHERE content_source_id='{source}' ORDER BY position LIMIT 1;")
            sql(f"UPDATE user_imports SET hidden_at=NULL WHERE id='{imported}';")
            automatic = f"SELECT find_cart_put('{owner}','{product}',NULL,'{{\"source_surface\":\"USER_IMPORT\",\"source_user_import_id\":\"{imported}\",\"source_content_source_id\":\"{source}\"}}',true);"
            removal = f"SELECT find_result_action('{owner}','{imported}','product','{product_row}',false,'c:{product}');"
            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(sql, [automatic, removal]))
            sql(automatic)
            assert sql(f"SELECT find_detail('{owner}','{imported}')->'outcome'->>'savedProducts';") == '0'
            print('PASS Find result removal races automatic delivery without resurrection')
            hypothesis = sql(f"SELECT id FROM content_source_places WHERE content_source_id='{source}' LIMIT 1;")
            canonical = sql("INSERT INTO places(provider,provider_place_id,name) VALUES('find-race','one','Fixture cafe') RETURNING id;")
            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(sql, [f"SELECT find_result_action('{owner}','{imported}','place','{hypothesis}',false);",
                                    f"SELECT place_mark_resolved('{hypothesis}','{canonical}');"]))
            sql(f"SELECT place_attach_import('{owner}','{hypothesis}','{source}','{imported}');")
            assert sql(f"SELECT find_detail('{owner}','{imported}')->'outcome'->>'savedPlaces';") == '0'
            print('PASS concurrent place promotion/removal retains removal and provenance')
            def toggle():
                for _ in range(8):
                    sql(f"SELECT find_result_action('{owner}','{imported}','product','{product_row}',true,'c:{product}');")
                    sql(removal)
            def read_consistent():
                for _ in range(8):
                    detail = json.loads(sql(f"SELECT find_detail('{owner}','{imported}');"))
                    assert detail['outcome']['savedProducts'] == int(any(p['saved'] for p in detail['products']))
            with ThreadPoolExecutor(max_workers=2) as pool:
                a = pool.submit(toggle)
                b = pool.submit(read_consistent)
                a.result(); b.result()
            def update_intent():
                try:
                    return sql(f"SELECT share_update_intent('{owner}','{imported}','place','fixture note',0);")
                except RuntimeError as error:
                    assert 'revision_conflict' in str(error)
                    return 'conflict'
            with ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(lambda _: update_intent(), range(2)))
            assert sorted(results) == ['1', 'conflict']
            print('PASS snapshot-consistent details during mutations and existing intent revision concurrency')
            sql((root / 'supabase/migrations/20261104120000_find_source_filter.sql').read_text())
            sql((root / 'supabase/migrations/20261104130000_find_stash_sources.sql').read_text())
            # Establish parity using the installed previous body on seeded, owned histories.
            def membership_set():
                return sql("SELECT md5(string_agg(to_jsonb(m)::text,',' ORDER BY m.import_id)) FROM find_import_memberships('55555555-5555-4555-8555-555555555555',ARRAY(SELECT id FROM user_imports)) m")
            def history_filters():
                return sql(f"""SELECT jsonb_agg(find_query_by_source('{owner}',src,status,1) ORDER BY src,status)
                  FROM unnest(ARRAY['all','instagram','youtube','web','image']) src
                  CROSS JOIN unnest(ARRAY['processing','completed','attention','saved']) status""")
            previous_filters = history_filters()
            previous_memberships = membership_set()
            sql((root / 'supabase/migrations/20261210080000_find_membership_counts.sql').read_text())
            assert membership_set() == previous_memberships
            assert history_filters() == previous_filters
            print('PASS membership projection parity with the prior function on the seeded account')
            # The pagination fixture exercises both branches after the intent-edit race.
            sql(f"SELECT share_update_intent('{owner}','{imported}','both',NULL,1);")
            integration = subprocess.run(['node', '--import', './backend/node_modules/tsx/dist/loader.mjs',
                                           'backend/src/user-import/find/queryIntegrationRunner.ts'], cwd=root,
                                          env={**env, 'FIND_TEST_PG_SOCKET': str(work)}, text=True,
                                          capture_output=True, timeout=60)
            if integration.returncode:
                raise RuntimeError(integration.stderr[-5000:] or integration.stdout[-5000:])
            print(integration.stdout.strip())
            print(sql((root / 'backend/scripts/sql/find_source_filter_checks.sql').read_text()))
            print(sql((root / 'backend/scripts/sql/find_stash_sources_checks.sql').read_text()))
            race_id = sql(f"""INSERT INTO user_imports(user_id,raw_input,source_url,normalized_url,dedupe_key,platform,content_source_id)
VALUES('{owner}','retry-delete-race','https://fixture.invalid/race','https://fixture.invalid/race','retry-delete-race','web','{source}') RETURNING id;""")
            delete_transaction = f"BEGIN; UPDATE user_imports SET hidden_at=clock_timestamp() WHERE id='{race_id}' AND user_id='{owner}'; SELECT pg_sleep(0.25); COMMIT;"
            retry_update = f"UPDATE user_imports SET attempt_started_at=clock_timestamp() WHERE id='{race_id}' AND user_id='{owner}' AND hidden_at IS NULL AND attempt_started_at IS NULL RETURNING id;"
            with ThreadPoolExecutor(max_workers=2) as pool:
                deletion = pool.submit(sql, delete_transaction)
                time.sleep(0.05)
                assert sql(retry_update) == '', 'A concurrent retry revived a deleted capture'
                deletion.result()
            assert sql(f"SELECT hidden_at IS NOT NULL FROM user_imports WHERE id='{race_id}';") == 't'
            sql(f"UPDATE user_imports SET hidden_at=NULL WHERE id='{race_id}' AND user_id='{owner}';")
            assert sql(f"SELECT hidden_at IS NULL FROM user_imports WHERE id='{race_id}';") == 't'
            print('PASS concurrent delete fences extraction retry; deliberate re-share can restore')
            sql(f"SELECT find_result_action('{owner}','{imported}','product','{product_row}',true,'c:{product}');")
            for label, query in (
                ('history source/status inner scan', f"SELECT * FROM find_read_rows('{owner}') WHERE item->>'sourceType'='youtube' AND item->'outcome'->>'category'='completed' ORDER BY created_at DESC,id DESC LIMIT 20"),
                ('source summary projection', f"SELECT find_source_summaries('{owner}','product',20)"),
                ('source saved-results inner projection', f"SELECT * FROM find_source_saved_rows('{owner}','{imported}') LIMIT 20"),
                ('cart active-owner scan', f"SELECT * FROM cart_items WHERE user_id='{owner}' AND removed_at IS NULL LIMIT 50"),
                ('places active-owner scan', f"SELECT * FROM user_place_saves WHERE user_id='{owner}' AND removed_at IS NULL LIMIT 50"),
            ):
                plan = json.loads(sql('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + query))[0]
                node = plan['Plan']
                print(f"PLAN {label}: {plan['Execution Time']:.3f} ms; root actual/estimated rows {node['Actual Rows']}/{node['Plan Rows']}; shared hits {node.get('Shared Hit Blocks',0)}, reads {node.get('Shared Read Blocks',0)}")
            sql(f"SELECT find_result_action('{owner}','{imported}','product','{product_row}',false,'c:{product}');")
            if not verify_images:
                sql(f"""INSERT INTO catalog_products(id) SELECT md5('find-cart-bench-'||n)::uuid FROM generate_series(1,500) n;
INSERT INTO cart_items(user_id,catalog_product_id) SELECT '{owner}',md5('find-cart-bench-'||n)::uuid FROM generate_series(1,500) n;
INSERT INTO content_source_places(content_source_id,extracted_name,resolution_state,unresolved_reason,hypothesis_key)
 SELECT '{source}','Benchmark place '||n,'unresolved','no_results','find-place-bench-'||n FROM generate_series(1,500) n;
INSERT INTO user_place_saves(user_id,content_source_place_id,content_source_id,user_import_id)
 SELECT '{owner}',id,'{source}','{imported}' FROM content_source_places WHERE hypothesis_key LIKE 'find-place-bench-%';
ANALYZE cart_items; ANALYZE user_place_saves;""")
                for label, query in (
                    ('Cart 500-item page', f"SELECT * FROM cart_items WHERE user_id='{owner}' AND removed_at IS NULL ORDER BY added_at DESC,id DESC LIMIT 200"),
                    ('Places 500-item page', f"SELECT * FROM user_place_saves WHERE user_id='{owner}' AND removed_at IS NULL ORDER BY created_at DESC,id DESC LIMIT 200"),
                ):
                    plan = json.loads(sql('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + query))[0]
                    node = plan['Plan']
                    print(f"PLAN {label}: {plan['Execution Time']:.3f} ms; root actual/estimated rows {node['Actual Rows']}/{node['Plan Rows']}; shared hits {node.get('Shared Hit Blocks',0)}, reads {node.get('Shared Read Blocks',0)}")


        if verify_images:
            sql("""CREATE TABLE public.users(id uuid PRIMARY KEY,deleted_at timestamptz,account_status text DEFAULT 'ACTIVE');
CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text); ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA storage TO anon,authenticated,service_role; GRANT ALL ON storage.objects TO anon,authenticated,service_role;
INSERT INTO users(id) SELECT id FROM auth.users;
""")
            sql((root / 'supabase/migrations/20261103150000_find_private_images.sql').read_text())
            sql((root / 'supabase/migrations/20261103170000_find_import_work_assert_fix.sql').read_text())
            print(sql((root / 'backend/scripts/sql/find_import_work_assert_fix_checks.sql').read_text()))
            print(sql((root / 'backend/scripts/sql/find_images_checks.sql').read_text()))
            image_test = subprocess.run(['node', '--import', './backend/node_modules/tsx/dist/loader.mjs',
                                         'backend/src/user-import/media/integrationRunner.ts'], cwd=root,
                                        env={**env, 'FIND_TEST_PG_SOCKET': str(work)},text=True,capture_output=True,timeout=60)
            if image_test.returncode:
                raise RuntimeError(image_test.stderr[-5000:] or image_test.stdout[-5000:])
            print(image_test.stdout.strip())

        if verify_delivery:
            sql((root / 'backend/scripts/sql/find_delivery_fixture.sql').read_text())
            for migration in ('20261012120000_notifications_inbox.sql', '20261013120000_notifications_push.sql',
                              '20261014120000_notifications_push_revocation.sql', '20261015120000_notifications_campaigns.sql',
                              '20261027130000_behavioral_measurement.sql', '20261027140000_creator_analytics.sql',
                              '20261027150000_admin_analytics.sql', '20261103160000_find_notifications_measurement.sql'):
                sql((root / 'supabase/migrations' / migration).read_text())
            print(sql((root / 'backend/scripts/sql/find_delivery_checks.sql').read_text()))
            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(sql, ['SELECT find_reconcile_delivery(true,true,25);'] * 2))
            print(sql("SELECT find_test_assert((SELECT count(*)=1 FROM notification_outbox WHERE payload->>'findId'='dddddddd-4444-4444-8444-444444444444'),'concurrent terminal reconciliation creates one capture notification');"))
            print('PASS concurrent Find delivery through the existing notification outbox')
            owner = '77777777-7777-4777-8777-777777777777'
            sql(f"SELECT find_test_empty('{owner}','dddddddd-8888-4888-8888-888888888888','cccccccc-8888-4888-8888-888888888888');")
            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(sql, ['SELECT find_reconcile_delivery(true,true,25);',
                                    f"SELECT analytics_set_preferences('{owner}',false,false);"]))
            print(sql(f"SELECT find_test_assert(NOT EXISTS(SELECT 1 FROM analytics_events WHERE actor_id='{owner}') AND (SELECT find_measurement_revision IS NULL FROM user_imports WHERE id='dddddddd-8888-4888-8888-888888888888'),'concurrent withdrawal fences operational measurement');"))
            print('PASS concurrent consent withdrawal and terminal reconciliation')

        if verify_queries:
            # Later historical phase migrations replace the schema marker; reapply the release
            # projection after all prerequisites and verify idempotency/permissions.
            sql((root / 'supabase/migrations/20261111170000_find_useful_completion.sql').read_text())
            assert sql('SELECT find_schema_version();') == '5'
            print(sql((root / 'backend/scripts/sql/find_useful_completion_checks.sql').read_text()))

        if verify_observations:
            assert verify_queries and verify_images
            sql('CREATE TABLE canonical_products(id uuid PRIMARY KEY);')
            sql((root / 'supabase/migrations/20261127120000_product_observations_media.sql').read_text())
            owner='11111111-1111-4111-8111-111111111111'
            imported='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
            source='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
            sql(f"UPDATE user_imports SET hidden_at=NULL WHERE id='{imported}';")
            candidate=sql(f"INSERT INTO content_source_products(content_source_id,external_id,name,extraction_method,processor_version,evidence) VALUES('{source}','universal-fixture','Chocolate Ice Cream','ai_extract','test','{{\"discoveryEligible\":true}}') RETURNING id;")
            before=int(json.loads(sql(f"SELECT find_detail('{owner}','{imported}');"))['outcome']['savedProducts'])
            sql(f"SELECT private_product_finding_save('{owner}','{imported}','{candidate}',true);")
            detail=json.loads(sql(f"SELECT find_detail('{owner}','{imported}');"))
            row=next(p for p in detail['products'] if p['id']==candidate)
            sql((root / 'supabase/migrations/20261203140000_find_stash_source_memberships.sql').read_text())
            results = json.loads(sql(f"SELECT find_source_results('{owner}','{imported}',50)"))
            assert any(r['kind']=='product' and r['result']['id']==candidate and r['result']['privateSaved'] for r in results['items'])
            summaries = json.loads(sql(f"SELECT find_source_summaries('{owner}','product',50)"))
            assert any(r['id']==imported for r in summaries['items'])
            assert row['privateSaved'] and row['privateFinding']
            assert detail['outcome']['savedProducts']==before+1
            sql(f"SELECT private_product_finding_remove('{owner}','{candidate}');")
            assert json.loads(sql(f"SELECT find_detail('{owner}','{imported}');"))['outcome']['savedProducts']==before
            print('PASS integrated Find projection, private save state and saved-history counters')
            sql((root / 'supabase/migrations/20261129120000_find_merchant_actions.sql').read_text())
            sql((root / 'supabase/migrations/20261130130000_find_auto_save_listings.sql').read_text())
            sql((root / 'supabase/migrations/20261205150000_stash_provider_previews.sql').read_text())
            sql(f"SELECT private_product_finding_save('{owner}','{imported}','{candidate}',true);")
            sql(f"""INSERT INTO find_offer_decisions(product_id,country,policy,expectation,actions,status,reason)
              VALUES('{candidate}','IN',1,'{{}}',jsonb_build_array(jsonb_build_object('merchant','bigbasket.com','expiresAt',now()+interval '1 hour'),
              jsonb_build_object('merchant','expired.example','expiresAt',now()-interval '1 hour')),'ready','fixture')""")
            expected = [{'merchant':'bigbasket.com','country':'IN'}]
            private = json.loads(sql(f"SELECT private_product_findings_read('{owner}')"))
            assert next(r for r in private if r['id']==candidate)['marketProviders']==expected
            summaries = json.loads(sql(f"SELECT find_source_summaries('{owner}','product',50)"))
            assert next(r for r in summaries['items'] if r['id']==imported)['marketProviders']==expected
            sql(f"DELETE FROM find_offer_decisions WHERE product_id='{candidate}'")
            sql(f"SELECT private_product_finding_remove('{owner}','{candidate}');")
            print('PASS source and private cards project active merchant identities')
            replay = subprocess.run(['node','--import','tsx','--test','--test-name-pattern=Find replay grounded-name-(oziva|index-only)',
                                     'src/content-source/processing/ContentSourceResolutionService.test.ts'],
                                    cwd=root/'backend',env={**env,'FIND_TEST_PG_SOCKET':str(work)},capture_output=True,text=True,timeout=60)
            if replay.returncode:
                raise RuntimeError(replay.stdout[replay.stdout.find('not ok'):][:2500]+replay.stderr[-2500:])
            print('PASS image and video identification, merchant discovery, PostgreSQL projection, client tap and lease recovery')
            for change in ('20261208130000_share_accept_with_intent.sql',
                           '20261208140000_find_branch_coverage.sql','20261208150000_find_note_target.sql',
                           '20261208160000_find_visual_recovery.sql','20261208170000_place_official_photo.sql',
                           '20261208180000_find_progressive_offer_revision.sql','20261208190000_find_identity_refinement.sql',
                           '20261209220000_exact_product_photo_outcome.sql','20261213100000_find_detail_model.sql'):
                sql((root/'supabase/migrations'/change).read_text())
            lease='88888888-8888-4888-8888-888888888888'
            sql(f"UPDATE user_imports SET interest_note='ice cream',interest_kind='product',intent_revision=intent_revision+1 WHERE id='{imported}'")
            sql(f"UPDATE user_imports SET stash_sync_lease='{lease}',stash_sync_until=now()+interval '1 minute' WHERE id='{imported}'")
            def choose(target):
                return sql(f"SELECT find_apply_note_target(user_id,id,intent_revision,stash_sync_revision,'{lease}',{target}) FROM user_imports WHERE id='{imported}'")
            assert choose(f"'{candidate}'")=='t'
            assert sql(f"SELECT removed_at IS NOT NULL FROM private_product_findings WHERE source_product_id='{candidate}' AND user_id='{owner}'")=='t'
            assert choose('NULL')=='t'
            assert choose("'99999999-9999-4999-8999-999999999999'")=='f'
            summary=json.loads(sql(f"SELECT find_outcome_memberships('{owner}',ARRAY['{imported}'::uuid])"))
            assert summary['missing_products']==0 and summary['found_places']==0
            print('PASS scoped outcome, leased note target and explicit removal preservation')
            sql(f"UPDATE content_sources SET media_kind='VIDEO',processing_status='QUEUED' WHERE id='{source}'")
            sql(f"SELECT import_work_claim('{source}','{lease}','fixture')")
            def recover():
                return sql(f"SELECT find_claim_visual_recovery('{source}','{lease}','{imported}')")
            assert not recover()
            sql(f"INSERT INTO find_offer_decisions(product_id,country,policy,expectation,actions,status,reason) VALUES ('{candidate}','IN',1,'{{}}','[]','exhausted','variant_missing')")
            assert recover()==candidate
            assert not recover()
            sql(f"UPDATE content_source_products SET model='new verified model' WHERE id='{candidate}'")
            assert sql(f"SELECT count(*) FROM find_offer_decisions WHERE product_id='{candidate}'")=='0'
            revision=sql(f"SELECT identity_revision FROM content_source_products WHERE id='{candidate}'")
            stale=json.dumps({'policy':1,'country':'IN','status':'ready','reason':'fixture','expectation':{},'actions':[{'id':'old','url':'https://fixture.invalid/old','expiresAt':'2099-01-01'}]})
            sql(f"SELECT find_commit_offers('{candidate}','{stale}',NULL,0)")
            assert sql(f"SELECT count(*) FROM find_offer_decisions WHERE product_id='{candidate}'")=='0'
            sql(f"SELECT private_product_finding_save('{owner}','{imported}','{candidate}',true)")
            sql(f"""UPDATE content_source_products SET name='Exact Ice Cream', evidence=evidence||'{{"refinedFinding":true}}',
              catalog_product_id='44444444-4444-4444-8444-444444444444' WHERE id='{candidate}'""")
            def refined_card():
                return next(p for p in json.loads(sql(f"SELECT find_detail('{owner}','{imported}')"))['products'] if p['id']==candidate)
            card=refined_card()
            assert card['discoverySeed']['model']=='new verified model'
            assert card['matchKind']=='exact' and card['saved'] and card['privateFinding'] and not card['removed']
            saved=json.loads(sql(f"SELECT private_product_findings_read('{owner}')"))
            assert [r['title'] for r in saved if r['id']==candidate]==['Exact Ice Cream']
            other_owner='22222222-2222-4222-8222-222222222222'
            sql(f"INSERT INTO auth.users(id) VALUES('{other_owner}') ON CONFLICT DO NOTHING")
            sql(f"INSERT INTO public.users(id) VALUES('{other_owner}') ON CONFLICT DO NOTHING")
            other_import=sql(f"""INSERT INTO user_imports(user_id,raw_input,source_url,normalized_url,dedupe_key,content_source_id)
              VALUES('{other_owner}','shared fixture','https://fixture.invalid/shared','https://fixture.invalid/shared','refinement-fixture','{source}') RETURNING id""")
            other_card=next(p for p in json.loads(sql(f"SELECT find_detail('{other_owner}','{other_import}')"))['products'] if p['id']==candidate)
            assert not other_card['saved'] and not other_card['removed']
            # Whichever transaction finishes first, an explicit removal wins.
            with ThreadPoolExecutor(max_workers=2) as pool:
                removal=pool.submit(sql,f"SELECT private_product_finding_remove('{owner}','{candidate}')")
                update=pool.submit(sql,f"UPDATE content_source_products SET name='Exact 24 oz Ice Cream' WHERE id='{candidate}'")
                removal.result(); update.result()
            sql(f"SELECT find_commit_offers('{candidate}','{stale}',NULL,{revision})")
            assert sql(f"SELECT count(*) FROM find_offer_decisions WHERE product_id='{candidate}'")=='0'
            current=stale.replace('"old"','"current"').replace('/old','/current')
            sql(f"SELECT find_commit_offers('{candidate}','{current}',NULL,identity_revision) FROM content_source_products WHERE id='{candidate}'")
            for action in ['old','current']:
                destination=sql(f"SELECT find_product_shopping_action('{owner}','{imported}','{candidate}','{action}','IN')->>'url'")
                assert destination==('' if action=='old' else 'https://fixture.invalid/current')
            assert refined_card()['removed'] and not refined_card()['saved']
            print('PASS stable exact card, owner save and tombstone, late offer rejection and current revision revalidation')
            sql(f"UPDATE content_sources SET processing_status='FAILED', failure_reason='exact_product_photo_unavailable' WHERE id='{source}'")
            def photo_outcome():
                return json.loads(sql(f"SELECT m->'outcome' FROM find_outcome_memberships('{owner}',ARRAY['{imported}'::uuid]) m"))
            assert photo_outcome()['category']=='attention' and photo_outcome()['canRetryExtraction']
            sql(f"UPDATE user_imports SET interest_kind='place' WHERE id='{imported}'")
            assert photo_outcome()['result']!='partial' or photo_outcome()['category']!='attention'
            sql(f"UPDATE content_sources SET processing_status='READY', failure_reason=NULL WHERE id='{source}'")
            print('PASS exact photo failure is retryable and scoped to product requests')
            print('PASS revised identity revokes old merchant actions')
            print('PASS visual recovery requires an observed identity rejection and admits one attempt')



        if verify_observations:
            # Compare complete outcomes at the current release schema. Include the
            # time-sensitive delayed flag in both reads by pinning fixture ages.
            def outcome_rows():
                return sql(f"SELECT jsonb_agg(m ORDER BY m->>'import_id') FROM find_outcome_memberships('{owner}', ARRAY(SELECT id FROM user_imports WHERE user_id='{owner}')) m")
            def saved_kind_pages():
                return sql(f"""SELECT jsonb_agg(find_query_by_source_kind('{owner}',src,kind,status,1) ORDER BY src,kind,status)
                   FROM unnest(ARRAY['all','web','image','instagram','youtube']) src
                   CROSS JOIN unnest(ARRAY['product','place']) kind
                   CROSS JOIN unnest(ARRAY['all','saved','attention','processing','completed']) status""")
            if verify_history_plans:
                plan_owner='aabbccdd-1111-4111-8111-222222222222'
                sql(f"INSERT INTO auth.users VALUES ('{plan_owner}')")
                sql(f"""INSERT INTO user_imports(user_id,raw_input,source_url,normalized_url,dedupe_key,platform,created_at)
                    SELECT '{plan_owner}', 'local','fixture','fixture','current-plan-'||n,'web',now()-n*interval '1 second'
                    FROM generate_series(1,10000) n; ANALYZE user_imports;""")
                def release_counts_plan():
                    return json.loads(sql(f"""EXPLAIN (ANALYZE, FORMAT JSON) SELECT count(*),
                      count(*) FILTER (WHERE m->'outcome'->>'category'='attention')
                      FROM find_outcome_memberships('{plan_owner}',ARRAY(SELECT id FROM user_imports WHERE user_id='{plan_owner}')) m"""))[0]['Execution Time']
                old_ms=release_counts_plan()
            prior_pages = saved_kind_pages()
            before = outcome_rows()
            sql((root / 'supabase/migrations/20261210120000_find_outcome_batch_projection.sql').read_text())
            assert outcome_rows() == before
            assert saved_kind_pages() == prior_pages
            if verify_history_plans:
                print(f'10,000 sparse Finds, same current-schema query: {old_ms} ms before, {release_counts_plan()} ms after')
            def all_pages(user):
                return sql(f"""SELECT jsonb_agg(find_query_by_source('{user}',src,status,1) ORDER BY src,status)
                   FROM unnest(ARRAY['all','web','image','instagram','youtube']) src
                   CROSS JOIN unnest(ARRAY['all','saved','attention','processing','completed']) status""")
            previous_pages = all_pages(owner)
            if verify_history_plans:
                def counts_request():
                    return json.loads(sql(f"EXPLAIN (ANALYZE,FORMAT JSON) SELECT find_query('{plan_owner}','counts',20,NULL,NULL,'all',NULL)"))[0]['Execution Time']
                baseline_ms = counts_request()
            sql((root / 'supabase/migrations/20261210150000_find_history_source_states.sql').read_text())
            assert all_pages(owner) == previous_pages and saved_kind_pages() == prior_pages
            sql(f"""BEGIN;
              INSERT INTO user_imports(id,user_id,raw_input,source_url,normalized_url,dedupe_key,platform)
              VALUES ('eeeeeeee-0000-4111-8111-111111111111','{owner}','fixture','fixture','fixture','missing-source-saved','web');
              INSERT INTO private_product_findings(user_id,source_product_id,import_id,snapshot)
                VALUES ('{owner}','{candidate}','eeeeeeee-0000-4111-8111-111111111111','{{}}')
                ON CONFLICT(user_id,source_product_id) DO UPDATE SET import_id=excluded.import_id,removed_at=NULL;
              DO $$ DECLARE kind text; fact jsonb; state record; BEGIN
              FOREACH kind IN ARRAY ARRAY['product','place'] LOOP
                UPDATE user_imports SET interest_kind=kind WHERE id='eeeeeeee-0000-4111-8111-111111111111';
                SELECT m->'outcome' INTO STRICT fact FROM find_outcome_memberships('{owner}',ARRAY['eeeeeeee-0000-4111-8111-111111111111'::uuid]) m;
                SELECT * INTO STRICT state FROM find_history_states('{owner}','all') WHERE id='eeeeeeee-0000-4111-8111-111111111111';
                IF state.category IS DISTINCT FROM (fact->>'category') OR
                   state.product_saved IS DISTINCT FROM ((fact->>'savedProducts')::int>0) OR state.product_saved IS DISTINCT FROM (kind='product')
                  THEN RAISE EXCEPTION 'Source-less finding parity failed'; END IF;
              END LOOP; END $$; ROLLBACK;""")
            if verify_history_plans:
                print(f'10,000 source-less Find counts RPC: {baseline_ms} ms before, {counts_request()} ms after')
                assert json.loads(sql(f"SELECT find_query('{plan_owner}','counts',20,NULL,NULL,'all',NULL)"))['counts']['attention'] == 10000
            if verify_history_plans:
                # The sparse benchmark above only covers pending imports without a source.
                # Exercise 10,000 distinct READY web sources, each with a resolved catalog product.
                sql(f"""INSERT INTO content_sources(id,platform,external_id,canonical_url,media_kind,processing_status,pipeline_version)
                   SELECT md5('linked-source-'||n)::uuid,'web','linked-'||n,'https://fixture.invalid/'||n,'WEB_PAGE','READY','fixture'
                   FROM generate_series(1,10000) n;
                   INSERT INTO content_source_products(content_source_id,position,external_id,name,extraction_method,processor_version,catalog_product_id)
                   SELECT md5('linked-source-'||n)::uuid,0,'product','Fixture product','cache','fixture','{product}'
                   FROM generate_series(1,10000) n;
                   UPDATE user_imports SET content_source_id=md5('linked-source-'||split_part(dedupe_key,'-',3))::uuid,
                     stash_sync_state='complete' WHERE user_id='{plan_owner}';
                   INSERT INTO cart_items(user_id,catalog_product_id) VALUES ('{plan_owner}','{product}');
                   UPDATE user_imports SET stash_sync_state=CASE WHEN split_part(dedupe_key,'-',3)::integer % 2=0 THEN 'complete' ELSE 'pending' END
                    WHERE user_id='{plan_owner}';
                   ANALYZE user_imports; ANALYZE content_sources; ANALYZE content_source_products;""")
                linked_before=counts_request()
                linked_counts=sql(f"SELECT find_query('{plan_owner}','counts',20,NULL,NULL,'all',NULL)->'counts'")
                assert json.loads(linked_counts)['saved']==10000 and json.loads(linked_counts)['completed']==5000, linked_counts
            sql((root/'supabase/migrations/20261210170000_find_batch_status_flags.sql').read_text())
            assert outcome_rows()==before and all_pages(owner)==previous_pages and saved_kind_pages()==prior_pages
            assert sql("SELECT count(*) FROM jsonb_array_elements($fixtures$"+corpus+
                       "$fixtures$::jsonb) c WHERE find_project_outcome(c->'row',(c->>'now')::timestamptz) IS DISTINCT FROM c->'expected'")=='0'
            if verify_history_plans:
                linked_after=counts_request()
                assert sql(f"SELECT find_query('{plan_owner}','counts',20,NULL,NULL,'all',NULL)->'counts'")==linked_counts
                print(f'10,000 distinct source-linked Finds with saved products: {linked_before} ms before, {linked_after} ms after; counts {linked_counts}')
            if verify_count_scale:
                from findCountsScale import check
                check(sql,root)
                assert outcome_rows()==before and all_pages(owner)==previous_pages and saved_kind_pages()==prior_pages
            print('PASS batched full-release outcome and private finding parity')

        if verify_readiness:
            assert verify_queries and verify_images and verify_delivery
            if not verify_count_scale:
                sql((root / 'supabase/migrations/20261210190000_find_history_counts_index.sql').read_text())
            assert sql("SELECT to_regprocedure('public.find_query(boolean,uuid,text,integer,timestamptz,uuid,text,uuid[])') IS NOT NULL") == 't'
            integrated = subprocess.run(['node', '--import', './backend/node_modules/tsx/dist/loader.mjs',
                                         'scripts/findReadinessIntegration.cjs'], cwd=root,
                                        env={**env, 'FIND_TEST_PG_SOCKET': str(work)},
                                        text=True, capture_output=True, timeout=120)
            if integrated.returncode:
                raise RuntimeError(integrated.stderr[-6000:] or integrated.stdout[-6000:])
            print(integrated.stdout.strip())



        if verify_history_plans:
            benchmark_owner = 'aabbccdd-1111-4111-8111-111111111111'
            sql(f"INSERT INTO auth.users VALUES ('{benchmark_owner}')")
            previous = 0
            for size in (20, 1000, 10000):
                sql(f"""INSERT INTO user_imports(user_id,raw_input,source_url,normalized_url,dedupe_key,platform,created_at)
                    SELECT '{benchmark_owner}', 'local', 'fixture', 'fixture', 'plan-'||n, 'web',
                      now()-n*interval '1 second' FROM generate_series({previous+1},{size}) n;
                    ANALYZE user_imports;""")
                previous = size
                plan = json.loads(sql(f"""EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON)
                    SELECT id,created_at FROM user_imports WHERE user_id='{benchmark_owner}' AND hidden_at IS NULL
                    ORDER BY created_at DESC,id DESC LIMIT 21"""))[0]
                scanned = plan['Plan']['Plans'][0]
                assert plan['Plan']['Actual Rows'] == min(size,21)
                if size >= 1000:
                    assert 'Index' in scanned['Node Type'] and scanned['Actual Rows'] <= 21, scanned
                count_plan = json.loads(sql(f"""EXPLAIN (ANALYZE,FORMAT JSON)
                    SELECT count(*), count(*) FILTER (WHERE m->'outcome'->>'category'='attention')
                    FROM find_outcome_memberships('{benchmark_owner}',ARRAY(SELECT id FROM user_imports
                    WHERE user_id='{benchmark_owner}' AND hidden_at IS NULL)) m"""))[0]
                reply = json.loads(sql(f"SELECT find_query('{benchmark_owner}','list',20)"))
                assert len(reply['items']) == 20 and reply['counts']['all'] == size
                print(f"PASS {size} Finds: page key scan={scanned['Node Type']}, rows={scanned['Actual Rows']}, "
                      f"page keys={plan['Execution Time']} ms, separate outcome count={count_plan['Execution Time']} ms")

    finally:
        if started:
            run('pg_ctl', '-D', work / 'data', '-m', 'immediate', '-w', 'stop')
        shutil.rmtree(work, ignore_errors=True)


if __name__ == '__main__':
    main()
