begin;
create sequence public.search_projection_version start with 2000000000000000;
create table public.search_projection_outbox (
 entity_type text not null,id uuid not null,version bigint not null,
 removal boolean not null, due_at timestamptz not null default now(), primary key(entity_type,id)
);
create index search_projection_due on public.search_projection_outbox(removal desc,due_at);
create table public.search_creator_fanout(id uuid primary key,after_id uuid);
create index if not exists search_creator_fanout_page on public.collections(creator_id,id);
alter table public.search_projection_outbox enable row level security;
alter table public.search_creator_fanout enable row level security;
revoke all on public.search_projection_outbox,public.search_creator_fanout from public,anon,authenticated,service_role;
revoke all on sequence public.search_projection_version from public,anon,authenticated,service_role;

-- Queue identities only; read the authoritative projection when the consumer claims.
create function public.search_projection_enqueue() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
 insert into search_projection_outbox(entity_type,id,version,removal)
 values(coalesce(new.entity_type,old.entity_type),coalesce(new.id,old.id),nextval('search_projection_version'),tg_op='DELETE')
 on conflict(entity_type,id) do update set version=nextval('search_projection_version'),removal=excluded.removal,due_at=now();
 return null;
end $$;
create trigger search_projection_enqueue after insert or update or delete on public.search_qa_documents
 for each row execute function public.search_projection_enqueue();

create function public.search_creator_changed() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 insert into search_creator_fanout values(coalesce(new.id,old.id),null) on conflict(id) do update set after_id=null;
 return null;
end $$;
create trigger search_creator_changed after update of display_name,username,profile_photo_url,account_status,deleted_at or delete on public.users
 for each row execute function public.search_creator_changed();

create function public.search_projection_claim() returns table(kind text,entity uuid,revision text,doc jsonb)
language plpgsql security definer set search_path=pg_catalog,public as $$
declare creator search_creator_fanout; ids uuid[];
begin
 select * into creator from search_creator_fanout order by id for update skip locked limit 1;
 if found then
   select array_agg(id order by id) into ids from (select id from collections where creator_id=creator.id
     and (creator.after_id is null or id>creator.after_id) order by id limit 100) batch;
   insert into search_projection_outbox(entity_type,id,version,removal)
     select 'collection',id,nextval('search_projection_version'),false from unnest(ids) id order by id
     on conflict(entity_type,id) do update set version=nextval('search_projection_version'),due_at=now();
   if cardinality(ids)=100 then update search_creator_fanout set after_id=ids[100] where id=creator.id;
   else delete from search_creator_fanout where id=creator.id; end if;
 end if;
 return query
 with batch as (select o.* from search_projection_outbox o where due_at<=now() order by removal desc,due_at,entity_type,id
    for update skip locked limit 20), claimed as (
   update search_projection_outbox o set due_at=now()+interval '1 minute' from batch b
   where o.entity_type=b.entity_type and o.id=b.id returning o.*
 )
 select c.entity_type,c.id,c.version::text,case when c.entity_type<>'collection' then d.document
   when u.id is null or u.deleted_at is not null or u.account_status not in ('ACTIVE','CREATED') then null
   else d.document || jsonb_build_object('creator',jsonb_build_object('creatorId',u.id,'username',u.username,
     'displayName',u.display_name,'avatarRef',u.profile_photo_url),
     'searchableText',concat_ws(' ',d.document->>'searchTitle',d.document->'searchKeywords',
       d.document->'searchBrands',d.document->'searchCategories',u.username,u.display_name)) end
 from claimed c left join search_qa_documents d on d.entity_type=c.entity_type and d.id=c.id
 left join collections col on c.entity_type='collection' and col.id=c.id
 left join users u on u.id=col.creator_id;
end $$;
create function public.search_projection_ack(p_kind text,p_id uuid,p_revision bigint) returns void
language sql security definer set search_path=pg_catalog,public as $$
 delete from search_projection_outbox where entity_type=p_kind and id=p_id and version=p_revision
$$;
revoke all on function public.search_projection_claim(),public.search_projection_ack(text,uuid,bigint),
 public.search_projection_enqueue(),public.search_creator_changed() from public,anon,authenticated;
grant execute on function public.search_projection_claim(),public.search_projection_ack(text,uuid,bigint) to service_role;
commit;
