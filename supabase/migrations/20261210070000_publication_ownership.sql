begin;
CREATE OR REPLACE FUNCTION public.publication_claim(p_ingest_id uuid,p_user_id uuid,p_attempt_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
SET statement_timeout='10s' SET lock_timeout='2s' AS $$
DECLARE r public.ingest_publication_leases;
BEGIN
 PERFORM 1 FROM public.ingest_requests WHERE id=p_ingest_id AND user_id=p_user_id FOR SHARE;
 IF NOT FOUND
 THEN RAISE EXCEPTION 'Ingest not found' USING ERRCODE='P0002'; END IF;
 INSERT INTO public.ingest_publication_leases(ingest_id,attempt_id,expires_at,active)
 VALUES(p_ingest_id,p_attempt_id,clock_timestamp()+interval '120 seconds',true)
 ON CONFLICT(ingest_id) DO NOTHING;
 SELECT * INTO STRICT r FROM public.ingest_publication_leases WHERE ingest_id=p_ingest_id FOR UPDATE;
 IF r.attempt_id=p_attempt_id AND r.active AND r.expires_at>clock_timestamp() THEN RETURN true; END IF;
 IF r.active AND r.expires_at>clock_timestamp() THEN RETURN false; END IF;
 UPDATE public.ingest_publication_leases SET attempt_id=p_attempt_id,active=true,
 expires_at=clock_timestamp()+interval '120 seconds' WHERE ingest_id=p_ingest_id;
 RETURN true;
END $$;
create function public.publication_owner_changed() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
 update ingest_publication_leases set active=false,expires_at=clock_timestamp() where ingest_id=new.id and active;
 return null;
end $$;
revoke all on function public.publication_owner_changed() from public,anon,authenticated;
create trigger publication_owner_changed after update of user_id on public.ingest_requests
 for each row when(old.user_id is distinct from new.user_id) execute function public.publication_owner_changed();
commit;
