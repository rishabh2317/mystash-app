INSERT INTO places(id,provider,provider_place_id,name)
 SELECT md5('venue'||n)::uuid,'google','window-fixture-'||n,'Venue '||n FROM generate_series(1,10000) n;
INSERT INTO user_place_saves(id,user_id,place_id,save_origin,created_at)
 SELECT md5('place-save'||n)::uuid,'ab000000-0000-4000-8000-000000000001',md5('venue'||n)::uuid,'direct',
 '2026-01-01'::timestamptz + (n/4)*interval '1 microsecond' FROM generate_series(1,10000) n;
ANALYZE user_place_saves;
DO $$
DECLARE u uuid:='ab000000-0000-4000-8000-000000000001'; win jsonb; anchor jsonb; old_revision text;
BEGIN
 win:=stash_place_window(u,NULL,NULL,24);
 IF jsonb_array_length(win->'keys')<>24 OR jsonb_array_length(win->'members')<>24 THEN RAISE EXCEPTION 'Window was not bounded'; END IF;
 anchor:=win->'next';old_revision:=win->>'revision';
 UPDATE user_place_saves SET removed_at=now() WHERE id=(anchor->>'id')::uuid;
 win:=stash_place_window(u,(anchor->>'stamp')::timestamptz,(anchor->>'id')::uuid,24);
 IF win->>'revision'=old_revision OR jsonb_array_length(win->'keys')<>24 OR (win->'keys')?(anchor->>'id') THEN RAISE EXCEPTION 'Removed anchor or stale revision';END IF;
 old_revision:=win->>'revision';
 UPDATE places SET name='Refined venue identity' WHERE id=md5('venue1')::uuid;
 IF stash_place_revision(u)=old_revision THEN RAISE EXCEPTION 'Missed identity refinement'; END IF;
 IF jsonb_array_length(stash_place_window(gen_random_uuid(),NULL,NULL,24)->'members')<>0 THEN RAISE EXCEPTION 'Owner scope';END IF;
 IF has_function_privilege('authenticated','stash_place_revision(uuid)','EXECUTE') OR has_function_privilege('anon','stash_place_window(uuid,timestamptz,uuid,integer)','EXECUTE') THEN RAISE EXCEPTION 'Client access';END IF;
END $$;
SELECT 'PASS 10000 place saves, bounded candidate and member reads, owner scope, revision changes after removal and refinement';
