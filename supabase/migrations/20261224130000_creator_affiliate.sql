begin;
alter table public.ingest_requests add column watch_url text check(length(watch_url)<=2048),
  add column creator_caption text check(length(creator_caption)<=800);
-- Original destinations are private and keyed by the existing draft identity.
-- The transient input is consumed in the SAME insert as its draft product.
create table public.creator_product_links (
  ingest_id uuid not null references public.ingest_requests on delete cascade,
  external_id text not null,
  creator_id uuid not null references auth.users on delete cascade,
  destination text not null check(length(destination) between 8 and 4096 and destination ~* '^https?://[^[:space:]]+$'),
  primary key(ingest_id,external_id)
);
alter table public.creator_product_links enable row level security;
revoke all on public.creator_product_links from public,anon,authenticated;
grant select,insert,delete on public.creator_product_links to service_role;
alter table public.ingest_draft_products add column creator_destination text check(creator_destination is null);
create function public.capture_creator_link() returns trigger language plpgsql set search_path=public,pg_temp as $$
declare owner_id uuid;
begin
 if new.creator_destination is null then return new; end if;
 select user_id into strict owner_id from ingest_requests where id=new.ingest_request_id
   and status in ('draft','ready_for_review','review_required','failed') for update;
 if new.provider is distinct from 'manual' then raise exception 'Manual links only'; end if;
 insert into creator_product_links values(new.ingest_request_id,new.external_id,owner_id,new.creator_destination);
 new.creator_destination:=null;
 return new;
end $$;
revoke all on function public.capture_creator_link() from public,anon,authenticated;
create trigger capture_creator_link before insert on public.ingest_draft_products
 for each row execute function public.capture_creator_link();

-- Never choose another creator's URL by catalog ID alone. An invalidated
-- creator offer returns a row with no destination so callers fail closed.
create function public.creator_product_destination(p_collection uuid,p_product uuid,p_tag uuid)
returns table(destination text,tag_id uuid) language sql stable set search_path=public,pg_temp as $$
 select case when c.status='published' and c.visibility in ('public','unlisted')
   and c.deleted_at is null and c.moderation_state='clear' and i.status='published'
   and t.tag_status='published' and t.visibility='visible' and t.include_in_publish and t.deleted_at is null
   and (p_tag is null or t.id=p_tag) then l.destination end,t.id
 from collections c join ingest_requests i on i.collection_id=c.id and i.user_id=c.creator_id
 join creator_product_links l on l.ingest_id=i.id and l.creator_id=c.creator_id
 join collection_product_tags t on t.collection_id=c.id and t.external_id=l.external_id
 where c.id=p_collection and t.catalog_product_id=p_product
$$;
revoke all on function public.creator_product_destination(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.creator_product_destination(uuid,uuid,uuid) to service_role;

CREATE OR REPLACE FUNCTION public.publication_ingest_identity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF OLD.collection_id IS NOT NULL AND NEW.collection_id IS NOT NULL AND OLD.collection_id<>NEW.collection_id
 THEN RAISE EXCEPTION 'Ingest Collection identity cannot be replaced' USING ERRCODE='23514'; END IF;
 IF NEW.status='published' AND OLD.status<>'published' AND NOT EXISTS(
  SELECT 1 FROM public.collections c LEFT JOIN public.videos v ON v.collection_id=c.id
  WHERE c.id=NEW.collection_id AND c.creator_id=NEW.user_id AND c.status='published' AND
   (v.id=NEW.video_id OR (new.platform='collection' and c.origin_platform='collection'
     and new.video_id is null and v.id is null and c.primary_media_id is null and not c.feed_eligible
     and public.publication_assert()=new.id))
 ) THEN RAISE EXCEPTION 'Publication identity is incomplete' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
-- Keep CollectionService validation/selection/search/eligibility semantics in TS.
-- Final projection replacement, ingest finalization and moderation fact are atomic.
CREATE OR REPLACE FUNCTION public.publication_finalize(p_ingest_id uuid,p_collection_id uuid,p_video jsonb,p_products jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
SET statement_timeout='20s' SET lock_timeout='2s' AS $$
DECLARE i uuid; draft public.ingest_requests; c public.collections; v uuid; products jsonb;
BEGIN
 i:=public.publication_assert();
 IF i IS DISTINCT FROM p_ingest_id THEN RAISE EXCEPTION 'Publication scope required' USING ERRCODE='55000'; END IF;
 SELECT * INTO STRICT draft FROM public.ingest_requests WHERE id=i FOR UPDATE;
 IF draft.collection_id IS DISTINCT FROM p_collection_id THEN
  RAISE EXCEPTION 'Publication Collection mismatch' USING ERRCODE='23514'; END IF;
 IF draft.status='published' THEN
  RETURN jsonb_build_object('videoId',draft.video_id,'collectionId',draft.collection_id,'products','[]'::jsonb);
 END IF;
 IF draft.status IN ('rejected','failed','processing') THEN
  RAISE EXCEPTION 'Draft cannot be finalized' USING ERRCODE='23514'; END IF;
 SELECT * INTO STRICT c FROM public.collections WHERE id=p_collection_id FOR UPDATE;
 IF c.creator_id<>draft.user_id OR c.status<>'published' OR c.deleted_at IS NOT NULL
 OR c.moderation_state IN ('takedown','rejected') THEN
  RAISE EXCEPTION 'Collection cannot be finalized' USING ERRCODE='23514'; END IF;
 IF jsonb_typeof(p_products) IS DISTINCT FROM 'array' OR jsonb_array_length(p_products)<1 THEN
  RAISE EXCEPTION 'Publication needs products' USING ERRCODE='23514'; END IF;
 IF p_video is null THEN
  IF draft.platform is distinct from 'collection' OR c.origin_platform is distinct from 'collection'
    OR c.primary_media_id is not null OR c.feed_eligible THEN
    RAISE EXCEPTION 'Missing required video' USING ERRCODE='23514';
  END IF;
  products:='[]'::jsonb;
 ELSE
 IF NOT EXISTS (select from collection_media m where m.id=c.primary_media_id and m.collection_id=c.id
   and m.is_primary and m.media_kind='video' and m.processing_status not in ('failed','archived')
   and m.source_availability not in ('restricted','unavailable') and p_video->>'url' in (m.canonical_url,m.source_url))
 THEN RAISE EXCEPTION 'Video does not match primary media' USING ERRCODE='23514'; END IF;
 v:=coalesce((p_video->>'id')::uuid,gen_random_uuid());
 IF v=p_collection_id THEN RAISE EXCEPTION 'Video and Collection IDs must be independent' USING ERRCODE='23514'; END IF;
 INSERT INTO public.videos(id,collection_id,url,thumbnail,creator_name,stash_score,product_name,embed_url,video_title,curator_id)
 VALUES(v,p_collection_id,p_video->>'url',p_video->>'thumbnail',p_video->>'creator_name',
 (p_video->>'stash_score')::numeric,p_video->>'product_name',p_video->>'embed_url',p_video->>'video_title',p_video->>'curator_id')
 ON CONFLICT(collection_id) DO UPDATE SET url=EXCLUDED.url,thumbnail=EXCLUDED.thumbnail,
 creator_name=EXCLUDED.creator_name,stash_score=EXCLUDED.stash_score,product_name=EXCLUDED.product_name,
 embed_url=EXCLUDED.embed_url,video_title=EXCLUDED.video_title,curator_id=EXCLUDED.curator_id
 RETURNING id INTO v;
 IF v=p_collection_id THEN RAISE EXCEPTION 'Video and Collection IDs must be independent' USING ERRCODE='23514'; END IF;
 DELETE FROM public.video_products WHERE video_id=v;
 WITH inserted AS (
  INSERT INTO public.video_products(video_id,name,price,image,merchant_url,affiliate_url,provider,sort_order,catalog_product_id,resolution_status)
  SELECT v,x.name,x.price,x.image,x.merchant_url,x.affiliate_url,x.provider,x.sort_order,x.catalog_product_id,x.resolution_status
  FROM jsonb_to_recordset(p_products) AS x(name text,price text,image text,merchant_url text,affiliate_url text,
   provider text,sort_order integer,catalog_product_id uuid,resolution_status text)
  RETURNING id,catalog_product_id,resolution_status,sort_order
 ) SELECT coalesce(jsonb_agg(to_jsonb(inserted) ORDER BY sort_order),'[]'::jsonb) INTO products FROM inserted;
 END IF;
 UPDATE public.ingest_requests SET status='published',video_id=v,collection_id=p_collection_id,
 updated_at=clock_timestamp() WHERE id=i;
 INSERT INTO public.moderation_actions(ingest_request_id,user_id,action,meta)
 VALUES(i,draft.user_id,'publish',jsonb_build_object('video_id',v,'collection_id',p_collection_id,'product_count',jsonb_array_length(p_products)));
 RETURN jsonb_build_object('videoId',v,'collectionId',p_collection_id,'products',products);
END $$;


commit;
