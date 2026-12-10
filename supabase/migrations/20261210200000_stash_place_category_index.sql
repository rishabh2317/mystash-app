BEGIN;
-- Store only presentation keys and counts. Media and credits are always read
-- through the current owner's normal hydration path.
CREATE TABLE public.stash_place_facet_headers (
 owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, revision text NOT NULL, summary jsonb NOT NULL
);
CREATE TABLE public.stash_place_facet_cards (
 owner_id uuid NOT NULL REFERENCES public.stash_place_facet_headers(owner_id) ON DELETE CASCADE,
 category text NOT NULL, position int NOT NULL, head text NOT NULL, entry jsonb NOT NULL,
 PRIMARY KEY(owner_id,category,position), UNIQUE(owner_id,category,head)
);
ALTER TABLE public.stash_place_facet_headers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stash_place_facet_cards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stash_place_facet_headers,public.stash_place_facet_cards FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.stash_place_facets_expire() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=public,pg_temp AS $$
BEGIN
 DELETE FROM stash_place_facet_headers h USING new_revisions r
 WHERE h.owner_id=r.user_id AND h.revision<>r.revision::text;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.stash_place_facets_expire() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER stash_place_facets_expire_update AFTER UPDATE ON public.stash_place_revisions
 REFERENCING NEW TABLE AS new_revisions FOR EACH STATEMENT EXECUTE FUNCTION public.stash_place_facets_expire();
CREATE TRIGGER stash_place_facets_expire_insert AFTER INSERT ON public.stash_place_revisions
 REFERENCING NEW TABLE AS new_revisions FOR EACH STATEMENT EXECUTE FUNCTION public.stash_place_facets_expire();

CREATE FUNCTION public.stash_place_facets_store(p_user uuid,p_revision text,p_summary jsonb,p_categories jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stash-place-facets:'||p_user::text,0));
 INSERT INTO stash_place_revisions(user_id,revision) SELECT id,0 FROM auth.users WHERE id=p_user
 ON CONFLICT(user_id) DO NOTHING;
 PERFORM 1 FROM stash_place_revisions WHERE user_id=p_user FOR SHARE;
 IF NOT FOUND OR stash_place_revision(p_user) IS DISTINCT FROM p_revision
 OR EXISTS(SELECT FROM stash_place_facet_headers WHERE owner_id=p_user AND revision=p_revision) THEN RETURN; END IF;
 DELETE FROM stash_place_facet_headers WHERE owner_id=p_user;
 INSERT INTO stash_place_facet_headers VALUES(p_user,p_revision,p_summary);
 INSERT INTO stash_place_facet_cards(owner_id,category,position,head,entry)
 SELECT p_user,category.key,card.ordinality,card.value->>'saveId',card.value
 FROM jsonb_each(p_categories) category
 CROSS JOIN LATERAL jsonb_array_elements(category.value) WITH ORDINALITY card;
END $$;

CREATE FUNCTION public.stash_place_facets_page(p_user uuid,p_revision text,p_category text,p_head text,p_stamp text,p_limit int)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH header AS (
  SELECT summary FROM stash_place_facet_headers WHERE owner_id=p_user AND revision=p_revision AND revision=stash_place_revision(p_user)
 ), anchor AS (
  SELECT CASE WHEN p_head IS NULL THEN 0 ELSE (SELECT position FROM stash_place_facet_cards
   WHERE owner_id=p_user AND category=p_category AND head=p_head AND entry->>'addedAt'=p_stamp) END AS pos
 )
 SELECT jsonb_build_object('view',summary,'cards',coalesce((SELECT jsonb_agg(entry ORDER BY position) FROM (
   SELECT position,entry FROM stash_place_facet_cards WHERE owner_id=p_user AND category=p_category AND position>pos
   ORDER BY position LIMIT least(greatest(p_limit,1),100)+1) page),'[]'::jsonb))
 FROM header,anchor WHERE pos IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.stash_place_facets_store(uuid,text,jsonb,jsonb),public.stash_place_facets_page(uuid,text,text,text,text,int)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.stash_place_facets_store(uuid,text,jsonb,jsonb),public.stash_place_facets_page(uuid,text,text,text,text,int)
 TO service_role;
COMMIT;
