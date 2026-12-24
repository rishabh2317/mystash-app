-- Disposable migrated database only. Exercise both branches of the original finalizer.
begin;
do $$
declare
 u uuid; i uuid; c uuid; t uuid; attempt uuid; m uuid; result jsonb;
 p uuid:=gen_random_uuid(); first_collection uuid; first_tag uuid;
 source text:='https://www.youtube.com/watch?v=abcdefghijk';
 raw text; payload jsonb; choice int;
begin
 insert into catalog_products(id,canonical_slug,name,normalized_name,merchant_url)
 values(p,'test-'||p,'Watch','watch','https://shop.example/products/watch');
 for choice in 1..2 loop
   u:=gen_random_uuid(); i:=gen_random_uuid(); c:=gen_random_uuid(); t:=gen_random_uuid(); attempt:=gen_random_uuid();
   raw:='https://shop.example/products/watch?tag='||choice||'&sig=a%2Bb#red';
   insert into auth.users(id) values(u);
   insert into collections(id,slug,creator_id,status,title,origin_type,origin_platform)
     values(c,'test-'||c,u,'ready_for_review','Watches','manual_curation','collection');
   insert into ingest_requests(id,user_id,collection_id,source_url,platform,status)
     values(i,u,c,'urn:mystash:collection:'||i,'collection','draft');
   insert into ingest_draft_products(ingest_request_id,external_id,name,price,provider,affiliate_url,creator_destination)
     values(i,'watch','Watch','—','manual','',raw);
   assert (select creator_destination is null and affiliate_url='' from ingest_draft_products where ingest_request_id=i);
   insert into collection_product_tags(id,collection_id,catalog_product_id,sort_order,is_primary,tag_source,external_id,
       selection_source,tag_status,name_snapshot,resolution_status)
     values(t,c,p,0,true,'manual','watch','CREATOR_MANUAL','published','Watch','UNVERIFIED');
   assert (select destination is null from creator_product_destination(c,p,t));
   assert publication_claim(i,u,attempt);
   assert not publication_claim(i,u,gen_random_uuid());
   perform set_config('request.headers',jsonb_build_object('x-mystash-publish-ingest',i,'x-mystash-publish-attempt',attempt)::text,true);
   if choice=2 then
     insert into collection_media(collection_id,is_primary,media_kind,source_provider,canonical_url,source_url,processing_status,source_availability)
       values(c,true,'video','youtube',source,source,'ready','available') returning id into m;
     payload:=jsonb_build_object('url',source,'thumbnail','cover','creator_name','owner','stash_score',4,'product_name','Watch');
   end if;
   update collections set status='published',visibility='public',primary_media_id=m,feed_eligible=m is not null where id=c;
   result:=publication_finalize(i,c,payload,jsonb_build_array(jsonb_build_object('name','Watch','price','—','image','cover',
     'sort_order',0,'catalog_product_id',p,'resolution_status','UNVERIFIED','provider','creator_studio')));
   assert (result->>'videoId' is null)=(choice=1);
   assert (select count(*) from videos where collection_id=c)=choice-1;
   assert (select destination from creator_product_destination(c,p,t))=raw;
   assert (publication_finalize(i,c,payload,'[]')->>'videoId') is not distinct from (result->>'videoId');
   perform publication_release(i,attempt);
   perform set_config('request.headers','{}',true);
   if choice=1 then first_collection:=c;first_tag:=t; end if;
 end loop;
 assert (select destination is null from creator_product_destination(c,p,first_tag));
 assert (select destination from creator_product_destination(first_collection,p,null)) like '%tag=1&%';
 -- Explicit saves retain their exact tag across retries, then refresh it after removal.
 result:=stash_catalog_put(u,p,jsonb_build_object('source_surface','COLLECTION','source_collection_id',first_collection,
   'source_creator_id',u,'source_collection_product_tag_id',first_tag));
 assert (result#>>'{item,source_collection_product_tag_id}')::uuid=first_tag;
 assert (result#>>'{item,source_creator_id}')::uuid<>u;
 result:=stash_catalog_put(u,p,jsonb_build_object('source_collection_id',c,'source_collection_product_tag_id',t));
 assert (result#>>'{item,source_collection_product_tag_id}')::uuid=first_tag;
 assert find_cart_remove(u,p,null);
 begin
   perform stash_catalog_put(u,p,jsonb_build_object('source_collection_id',c,'source_collection_product_tag_id',first_tag));
   raise exception 'accepted foreign tag';
 exception when check_violation then null; end;
 update collections set visibility='unlisted' where id=c;
 result:=stash_catalog_put(u,p,jsonb_build_object('source_surface','COLLECTION','source_collection_id',c));
 assert (result#>>'{item,source_collection_product_tag_id}')::uuid=t;
 assert (result#>>'{item,source_creator_id}')::uuid=u;
 assert (select destination from creator_product_destination(c,p,t))=raw;
 assert find_cart_remove(u,p,null);
 result:=stash_catalog_put(u,p,'{}');
 assert result#>>'{item,source_collection_product_tag_id}' is null;
 assert result#>>'{item,source_collection_id}' is null;
 assert not has_function_privilege('authenticated','stash_catalog_put(uuid,uuid,jsonb)','execute');
 update collections set status='unpublished' where id=c;
 assert (select destination is null from creator_product_destination(c,p,null));
 assert not has_table_privilege('anon','creator_product_links','select');
 assert not has_function_privilege('authenticated','creator_product_destination(uuid,uuid,uuid)','execute');
end $$;
rollback;

begin;
do $$
declare op uuid:=gen_random_uuid(); stats record;
begin
 assert not has_table_privilege('authenticated','creator_product_aliases','select');
 assert not has_table_privilege('anon','creator_extraction_daily','select');
 insert into finops_events(operation_id,provider,stage,billing_scope,state,gross_usd,counters)
 values(op,'local','creator_preview','fixture','observed',0,'{"ms":90,"quality":80,"success":1}'),
       (op,'local','creator_preview','fixture','observed',0,'{"ms":100,"quality":0,"success":0,"blocked":1}'),
       (op,'local','sample','fixture','observed',0.01,'{}');
 select * into stats from creator_extraction_daily order by day desc limit 1;
 assert stats.links=2 and stats.blocked=1 and stats.success_pct=50 and stats.operation_gross_usd=0.01;
end $$;
rollback;
