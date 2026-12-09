BEGIN;
CREATE INDEX IF NOT EXISTS stash_places_window_idx ON public.user_place_saves(user_id,created_at DESC,id DESC) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS stash_unresolved_place_source_idx ON public.user_place_saves(user_id,content_source_id,id) WHERE place_id IS NULL AND removed_at IS NULL;

-- Advance an owner's paging revision in the same transaction as any membership,
-- evidence, or place edit that can change grouping, visibility or attribution.
CREATE TABLE public.stash_place_revisions (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 revision bigint NOT NULL
);
ALTER TABLE public.stash_place_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stash_place_revisions FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX IF NOT EXISTS stash_place_hypothesis_owners ON public.user_place_saves(content_source_place_id,user_id) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS stash_place_canonical_owners ON public.user_place_saves(place_id,user_id) WHERE removed_at IS NULL;
CREATE FUNCTION public.stash_place_revision_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE owners uuid[];
BEGIN
 IF TG_TABLE_NAME IN ('user_place_saves','user_place_save_sources') THEN
   IF TG_OP='DELETE' THEN owners:=ARRAY[OLD.user_id];
   ELSIF TG_OP='INSERT' THEN owners:=ARRAY[NEW.user_id];
   ELSE owners:=ARRAY[OLD.user_id,NEW.user_id]; END IF;
 ELSIF TG_TABLE_NAME='places' THEN
   SELECT array_agg(DISTINCT user_id) INTO owners FROM user_place_saves WHERE place_id=NEW.id AND removed_at IS NULL;
 ELSE
   SELECT array_agg(DISTINCT user_id) INTO owners FROM user_place_saves WHERE content_source_place_id=NEW.id AND removed_at IS NULL;
 END IF;
 INSERT INTO stash_place_revisions AS r(user_id,revision)
 SELECT id,1 FROM auth.users WHERE id=ANY(owners) ORDER BY id
 ON CONFLICT(user_id) DO UPDATE SET revision=r.revision+1;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.stash_place_revision_change() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER stash_place_membership_change AFTER INSERT OR UPDATE OR DELETE ON public.user_place_saves
 FOR EACH ROW EXECUTE FUNCTION public.stash_place_revision_change();
CREATE TRIGGER stash_place_attribution_change AFTER INSERT OR UPDATE OR DELETE ON public.user_place_save_sources
 FOR EACH ROW EXECUTE FUNCTION public.stash_place_revision_change();
CREATE TRIGGER stash_place_identity_change AFTER UPDATE ON public.places
 FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION public.stash_place_revision_change();
CREATE TRIGGER stash_place_hypothesis_change AFTER UPDATE ON public.content_source_places
 FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION public.stash_place_revision_change();
CREATE FUNCTION public.stash_place_revision(p_user uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce((SELECT revision FROM stash_place_revisions WHERE user_id=p_user),0)::text
$$;
REVOKE ALL ON FUNCTION public.stash_place_revision(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.stash_place_revision(uuid) TO service_role;

CREATE INDEX IF NOT EXISTS stash_place_link_hypothesis ON public.user_place_save_sources(user_id,content_source_place_id,save_id);
CREATE INDEX IF NOT EXISTS stash_place_link_save ON public.user_place_save_sources(user_id,save_id,content_source_place_id);
-- A canonical place has one save per owner. Unresolved refinements can depend on
-- other mentions from the same source, including an older save outside the window.
CREATE FUNCTION public.stash_place_window(p_user uuid,p_before timestamptz,p_id uuid,p_limit integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp SET plan_cache_mode=force_custom_plan AS $$
DECLARE result jsonb;
BEGIN
 IF p_user IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR (p_before IS NULL)<>(p_id IS NULL)
 THEN RAISE EXCEPTION 'Invalid Places page' USING ERRCODE='22023'; END IF;
 WITH RECURSIVE seed AS MATERIALIZED (
   SELECT id,created_at,place_id,content_source_id FROM user_place_saves
   WHERE user_id=p_user AND removed_at IS NULL AND (p_before IS NULL OR (created_at,id)<(p_before,p_id))
   ORDER BY created_at DESC,id DESC LIMIT p_limit+1
 ), page AS MATERIALIZED (
   SELECT * FROM seed ORDER BY created_at DESC,id DESC LIMIT p_limit
 ), members(id,place_id,content_source_id) AS (
   SELECT id,place_id,content_source_id FROM page
   UNION
   SELECT related.id, related.place_id, related.content_source_id FROM members m
   CROSS JOIN LATERAL (
     SELECT s.id,s.place_id,s.content_source_id FROM user_place_saves s
     WHERE m.place_id IS NULL AND s.user_id=p_user AND s.removed_at IS NULL AND s.place_id IS NULL
       AND s.content_source_id=m.content_source_id
     UNION ALL
     SELECT s.id,s.place_id,s.content_source_id FROM user_place_save_sources a
     JOIN user_place_save_sources b ON b.user_id=p_user AND b.content_source_place_id=a.content_source_place_id
     JOIN user_place_saves s ON s.id=b.save_id AND s.user_id=p_user AND s.removed_at IS NULL
     WHERE a.user_id=p_user AND a.save_id=m.id AND ((m.place_id IS NULL)<>(s.place_id IS NULL))
   ) related
 )
 SELECT jsonb_build_object('revision',stash_place_revision(p_user),'keys',coalesce((SELECT jsonb_agg(id ORDER BY created_at DESC,id DESC) FROM page),'[]'::jsonb),
   'members',coalesce((SELECT jsonb_agg(id) FROM members),'[]'::jsonb),
   'next',CASE WHEN (SELECT count(*) FROM seed)>p_limit THEN (SELECT jsonb_build_object('id',id,'stamp',created_at)
     FROM page ORDER BY created_at,id LIMIT 1) END) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.stash_place_window(uuid,timestamptz,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.stash_place_window(uuid,timestamptz,uuid,integer) TO service_role;
COMMIT;
