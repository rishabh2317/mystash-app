"""Check the real PostgreSQL outbox and QA projection in the disposable Stash fixture."""
def check_search_outbox(sql,migrations):
    sql("""create schema if not exists extensions;
        alter table users add column if not exists display_name text,add column creator_status text;
        alter table collections add column search_eligible boolean,add column published_at timestamptz,
        add column title text;""")
    sql((migrations/'20261109210000_search_qa_postgres.sql').read_text())
    sql((migrations/'20261210050000_search_projection_outbox.sql').read_text())
    sql("""do $$ declare owner uuid:='11111111-1111-4111-8111-111111111111'; batch record;
        first_id uuid; old_revision bigint; n integer:=0;
        begin
        insert into collections(id,creator_id,status,visibility,moderation_state,search_eligible,published_at,title)
          select gen_random_uuid(),owner,'published','public','clear',true,now(),'fixture' from generate_series(1,601);
        update users set display_name='Renamed fixture' where id=owner;
        -- A lost acknowledgement leaves the work recoverable when the lease expires.
        select entity,revision into first_id,old_revision from search_projection_claim() where kind='collection' limit 1;
        if first_id is null then raise exception 'missing collection claim'; end if;
        update collections set visibility='private' where id=first_id;
        perform search_projection_ack('collection',first_id,old_revision);
        if not exists(select from search_projection_outbox where id=first_id and removal)
          then raise exception 'late ack removed revocation';end if;
        update search_projection_outbox set due_at=now();
        for i in 1..60 loop
          for batch in select * from search_projection_claim() loop
            if batch.entity=first_id and batch.doc is not null then raise exception 'revoked doc';end if;
            if batch.kind='collection' and batch.doc is not null then
              if batch.doc#>>'{creator,displayName}' is distinct from 'Renamed fixture' then raise exception 'stale creator';end if;
              n:=n+1;
            end if;
            perform search_projection_ack(batch.kind,batch.entity,batch.revision::bigint);
          end loop;
        end loop;
        if n<600 or exists(select from search_projection_outbox) or exists(select from search_creator_fanout)
          then raise exception 'incomplete drain %',n;end if;
        end $$;""")
    print('PASS durable search projection for 601 collections, revocation priority, lost ack, creator fan-out and recovery')
