"""Compare the two actual RPC definitions on the same owner and snapshot."""
import json
from statistics import median

def check(sql, root):
    owner = '70000000-0000-4000-8000-000000000001'
    source = '70000000-0000-4000-8000-000000000002'
    imp = '70000000-0000-4000-8000-000000000003'
    sql(f"""insert into auth.users values ('{owner}');
      insert into content_sources(id) values ('{source}');
      insert into user_imports(id,user_id,content_source_id) values ('{imp}','{owner}','{source}');
      insert into content_source_places(id,content_source_id,extracted_name,resolution_state,unresolved_reason,hypothesis_key)
        select md5('scale-h'||n)::uuid,'{source}','Recorded venue','unresolved','ambiguous',n::text from generate_series(1,1000) n;
      insert into user_place_saves(id,user_id,content_source_id,content_source_place_id,user_import_id)
        select md5('scale-s'||n)::uuid,'{owner}','{source}',md5('scale-h'||n)::uuid,'{imp}' from generate_series(1,1000) n;
      analyze user_place_saves; analyze user_place_save_sources;""")
    rpc = f"stash_place_window('{owner}',null,null,24)"
    def snapshot():
        page = json.loads(sql('select '+rpc))
        assert len(page['keys'])==24 and len(set(page['members']))==1000
        page['members'].sort()
        return page
    def timing():
        return median(json.loads(sql('explain (analyze, format json) select '+rpc))[0]['Execution Time'] for _ in range(5))
    before = snapshot()
    old = timing()
    sql((root/'supabase/migrations/20261210180000_place_window_expansion.sql').read_text())
    assert snapshot()==before
    print(f'1000 same-source Places, database window median: {old} ms before, {timing()} ms after')
