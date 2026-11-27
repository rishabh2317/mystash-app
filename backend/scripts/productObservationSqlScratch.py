"""Disposable Unix-socket PostgreSQL verification. Never connects to linked Supabase."""
from pathlib import Path
import subprocess,tempfile,os,shutil
root=Path(__file__).resolve().parents[2];work=Path(tempfile.mkdtemp(prefix='mystash-observation-pg-'));port='55441'
env={**os.environ,'PGOPTIONS':'-c client_min_messages=warning'}
def run(args,**kw):return subprocess.run(args,check=True,text=True,env=env,**kw)
def sql(value):return run(['psql','-X','-q','-A','-t','-h',str(work),'-p',port,'-U','postgres','-v','ON_ERROR_STOP=1'],input=value,capture_output=True).stdout
started=False
try:
 run(['initdb','-D',str(work/'data'),'-U','postgres','-A','trust'],stdout=subprocess.DEVNULL)
 run(['pg_ctl','-D',str(work/'data'),'-o',f"-p {port} -k {work} -c listen_addresses=''",'-l',str(work/'log'),'-w','start'],stdout=subprocess.DEVNULL);started=True
 sql('''CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role BYPASSRLS;
 CREATE TABLE users(id uuid PRIMARY KEY,deleted_at timestamptz,account_status text DEFAULT 'ACTIVE');
 CREATE TABLE content_sources(id uuid PRIMARY KEY,owner_id uuid,processing_status text);
 CREATE TABLE user_imports(id uuid PRIMARY KEY,user_id uuid,content_source_id uuid,hidden_at timestamptz,platform text);
 CREATE TABLE content_source_products(id uuid PRIMARY KEY,content_source_id uuid,evidence jsonb,name text,brand text,model text,image text);
 CREATE TABLE canonical_products(id uuid PRIMARY KEY);
 CREATE TABLE content_source_import_progress(content_source_id uuid,lease_active boolean,product_status text,place_status text,finished_at timestamptz);
 CREATE TABLE find_image_assets(source_id uuid,state text,upload_expires_at timestamptz,verify_until timestamptz);
 GRANT USAGE ON SCHEMA public TO anon,authenticated,service_role;
 ''')
 sql((root/'supabase/migrations/20261127120000_product_observations_media.sql').read_text())
 user='00000000-0000-4000-8000-000000000001';other='00000000-0000-4000-8000-000000000002';source='00000000-0000-4000-8000-000000000003';imp='00000000-0000-4000-8000-000000000004';product='00000000-0000-4000-8000-000000000005'
 sql(f"INSERT INTO users(id) VALUES('{user}'),('{other}');INSERT INTO content_sources VALUES('{source}','{user}','PROCESSING');INSERT INTO user_imports VALUES('{imp}','{user}','{source}',NULL,'image');INSERT INTO content_source_products VALUES('{product}','{source}','{{\"discoveryEligible\":true}}','Chocolate Ice Cream','Example',NULL,NULL);")
 assert sql(f"SELECT private_product_finding_save('{user}','{imp}','{product}',true)->>'saved';").strip()=='true'
 assert sql(f"SELECT jsonb_array_length(private_product_findings_read('{user}'));").strip()=='1'
 assert sql(f"SELECT jsonb_array_length(private_product_findings_read('{other}'));").strip()=='0'
 sql(f"DO $$ BEGIN PERFORM private_product_finding_save('{other}','{imp}','{product}',true);RAISE EXCEPTION 'cross-owner mutation admitted';EXCEPTION WHEN no_data_found THEN NULL;END $$;")
 for role in ['anon','authenticated']:
  sql(f"SET ROLE {role};DO $$ BEGIN PERFORM * FROM private_product_findings;RAISE EXCEPTION 'RLS bypass';EXCEPTION WHEN insufficient_privilege THEN NULL;END $$;RESET ROLE;")
 asset=sql(f"SELECT product_media_register('{source}','preview','find-private-images','{user}/opaque/thumbnail.jpg',repeat('a',64),20000);").strip()
 assert sql(f"SELECT find_product_image('{user}','{imp}','{product}')->>'revision';").strip()=='1'
 assert sql(f"SELECT find_product_image('{other}','{imp}','{product}') IS NULL;").strip()=='t'
 assert sql('SELECT count(*) FROM product_media_retention_preview();').strip()=='0'
 sql(f"INSERT INTO content_source_import_progress VALUES('{source}',false,'complete','complete',now()-interval '8 days');UPDATE content_sources SET processing_status='READY';")
 assert sql('SELECT count(*) FROM product_media_retention_preview();').strip()=='0' # retained preview ref
 sql(f"UPDATE user_imports SET hidden_at=now() WHERE id='{imp}';")
 assert sql(f"SELECT find_product_image('{user}','{imp}','{product}') IS NULL;").strip()=='t'
 assert sql(f"SELECT jsonb_array_length(private_product_findings_read('{user}'));").strip()=='1' # saved observation survives hidden capture
 assert sql(f"SELECT private_product_finding_image('{user}','{product}') IS NOT NULL;").strip()=='t'
 assert sql(f"SELECT private_product_preview_keep('{user}/opaque/thumbnail.jpg');").strip()=='t'
 sql(f"SELECT private_product_finding_remove('{user}','{product}');")
 assert sql(f"SELECT private_product_preview_keep('{user}/opaque/thumbnail.jpg');").strip()=='f'
 print('PASS: migration, grants/RLS, owner-only save/read, durable media authorization, pin retention and revocation')
finally:
 if started:run(['pg_ctl','-D',str(work/'data'),'-m','immediate','stop'],stdout=subprocess.DEVNULL)
 shutil.rmtree(work)
