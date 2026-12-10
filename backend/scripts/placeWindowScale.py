"""Compare the two actual RPC definitions on the same owner and snapshot."""
import json
import os
from statistics import median

def check(sql, root):
    size = int(os.environ.get('MYSTASH_SCALE_RECORDS', '1000'))
    assert size in (1000, 10000)
    owner = '70000000-0000-4000-8000-000000000001'
    source = '70000000-0000-4000-8000-000000000002'
    imp = '70000000-0000-4000-8000-000000000003'
    sql(f"""insert into auth.users values ('{owner}');
      insert into content_sources(id) values ('{source}');
      insert into user_imports(id,user_id,content_source_id) values ('{imp}','{owner}','{source}');
      insert into content_source_places(id,content_source_id,extracted_name,resolution_state,unresolved_reason,hypothesis_key)
        select md5('scale-h'||n)::uuid,'{source}','Recorded venue','unresolved','ambiguous',n::text from generate_series(1,{size}) n;
      insert into user_place_saves(id,user_id,content_source_id,content_source_place_id,user_import_id)
        select md5('scale-s'||n)::uuid,'{owner}','{source}',md5('scale-h'||n)::uuid,'{imp}' from generate_series(1,{size}) n;
      analyze user_place_saves; analyze user_place_save_sources;""")
    rpc = f"stash_place_window('{owner}',null,null,24)"
    def snapshot():
        page = json.loads(sql('select '+rpc))
        assert len(page['keys'])==24 and len(set(page['members']))==size
        page['members'].sort()
        return page
    def timing():
        return median(json.loads(sql('explain (analyze, format json) select '+rpc))[0]['Execution Time'] for _ in range(5))
    def mixed_graph():
        # An unresolved mention may lead to a canonical save. Sharing a second
        # attribution between two canonical saves cannot join them directly.
        output=sql(f"""begin;
          insert into places(id,provider,provider_place_id,name) select md5('scale-canonical-'||n)::uuid,
            'test','scale-canonical-'||n,'Venue' from generate_series(1,2) n;
          update user_place_saves set place_id=md5('scale-canonical-1')::uuid,created_at='2000-01-01' where id=md5('scale-s1')::uuid;
          update user_place_saves set place_id=md5('scale-canonical-2')::uuid,created_at='2000-01-01' where id=md5('scale-s2')::uuid;
          insert into user_place_save_sources(save_id,user_id,content_source_place_id,content_source_id,user_import_id)
          select md5('scale-s'||n)::uuid,'{owner}', md5('scale-h'||h)::uuid,'{source}','{imp}'
          from (values(3,3),(1,3),(1,1),(2,1)) links(n,h);
          select jsonb_build_object('count',jsonb_array_length(w->'members'),
            'first',(w->'members')?(md5('scale-s1')::uuid)::text,
            'second',(w->'members')?(md5('scale-s2')::uuid)::text)
          from (select {rpc} w) page; rollback;""")
        assert json.loads(output)==dict(count=size-1,first=True,second=False)
    # Keep the historical recursive comparison on its original fixture.
    if size == 1000:
        mixed_graph()
        before = snapshot()
        old = timing()
    sql((root/'supabase/migrations/20261210180000_place_window_expansion.sql').read_text())
    current = snapshot()
    if size == 1000:
        assert current == before
    mixed_graph()
    if size == 1000:
        print(f'Historical window median: {old} ms')
    print(f'{size} same-source Places, current window median: {timing()} ms')
