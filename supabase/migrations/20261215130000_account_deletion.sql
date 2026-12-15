BEGIN;

-- Keep a receipt after erasure without retaining the account identifier.
CREATE TABLE public.account_deletion_requests (
  receipt_hash text PRIMARY KEY CHECK (receipt_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid UNIQUE,
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  completed_at timestamptz,
  lease uuid,
  lease_until timestamptz,
  CHECK ((user_id IS NULL) = (completed_at IS NOT NULL))
);
ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletion_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.account_deletion_requests TO service_role;
CREATE INDEX account_deletion_pending ON public.account_deletion_requests (available_at)
  WHERE completed_at IS NULL;

-- An administrator's policy can remain active after their own account is gone.
ALTER TABLE public.token_policies ALTER COLUMN actor DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.mystash_session_allowed() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS (SELECT 1 FROM auth.users WHERE id=auth.uid())
   AND NOT EXISTS (SELECT 1 FROM public.users WHERE id=auth.uid()
     AND (deleted_at IS NOT NULL OR account_status='DELETED'))
   AND NOT EXISTS (SELECT 1 FROM public.account_deletion_requests WHERE user_id=auth.uid())
$$;

CREATE FUNCTION public.prevent_account_deletion_restore() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.deleted_at IS NULL AND NEW.account_status<>'DELETED'
    AND EXISTS (SELECT 1 FROM public.account_deletion_requests WHERE user_id=NEW.id) THEN
    RAISE EXCEPTION 'Account deletion has already been requested' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.prevent_account_deletion_restore() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER prevent_account_deletion_restore BEFORE UPDATE OF deleted_at,account_status
  ON public.users FOR EACH ROW EXECUTE FUNCTION public.prevent_account_deletion_restore();

CREATE FUNCTION public.request_account_deletion(p_user uuid, p_receipt_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
  requested timestamptz := clock_timestamp();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('account-deletion:'||p_user,0));
  PERFORM 1 FROM auth.users WHERE id=p_user FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  INSERT INTO public.account_deletion_requests(receipt_hash,user_id,available_at)
    VALUES (p_receipt_hash,p_user,requested)
    ON CONFLICT(user_id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN EXISTS (SELECT 1 FROM public.account_deletion_requests WHERE user_id=p_user AND receipt_hash=p_receipt_hash);
  END IF;

  UPDATE public.users SET account_status='DELETED',deleted_at=coalesce(deleted_at,requested),
    email_mirrored=NULL, display_name=NULL, profile_photo_url=NULL, bio=NULL, website_url=NULL, social_links='{}'
    WHERE id=p_user;

  -- A deleted timestamp hides direct URLs as well as feed/search eligibility.
  UPDATE public.collections SET deleted_at=coalesce(deleted_at,requested),
    feed_eligible=false,search_eligible=false,recs_eligible=false,updated_at=requested
    WHERE creator_id=p_user;

  UPDATE auth.users SET banned_until=greatest(banned_until,requested+interval '100 years') WHERE id=p_user;
  DELETE FROM auth.sessions WHERE user_id=p_user;
  DELETE FROM public.push_registrations WHERE user_id=p_user;
  RETURN true;
END $$;

-- In-flight signed Find uploads can outlive a session. Finish only after the
-- upload URLs expire, so a caller cannot recreate an object after erasure.
CREATE FUNCTION public.claim_account_deletion(p_lease uuid)
RETURNS TABLE(user_id uuid,requested_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  DELETE FROM public.account_deletion_requests
    WHERE completed_at < now()-interval '30 days';
  RETURN QUERY
    WITH candidate AS (
      SELECT r.receipt_hash FROM public.account_deletion_requests r
        WHERE r.completed_at IS NULL AND r.available_at<=clock_timestamp()
          AND (r.lease_until IS NULL OR r.lease_until<=clock_timestamp())
          AND NOT EXISTS (SELECT 1 FROM public.find_image_assets a
            WHERE a.user_id=r.user_id AND a.upload_expires_at>clock_timestamp())
        ORDER BY r.requested_at LIMIT 1 FOR UPDATE OF r SKIP LOCKED
    )
    UPDATE public.account_deletion_requests r
      SET lease=p_lease,lease_until=now()+interval '10 minutes'
      FROM candidate c WHERE r.receipt_hash=c.receipt_hash
      RETURNING r.user_id,r.requested_at;
END $$;

-- Storage bytes must be removed through the Storage API before their owner
-- and media metadata are erased. Re-reading this list also verifies removal.
CREATE FUNCTION public.account_deletion_files(p_user uuid, p_lease uuid)
RETURNS TABLE(bucket text,path text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT o.bucket_id,o.name FROM storage.objects o
    WHERE EXISTS (SELECT 1 FROM public.account_deletion_requests r
      WHERE r.user_id=p_user AND r.lease=p_lease AND r.lease_until>now())
    AND (
      o.owner_id=p_user::text OR (o.bucket_id='profile-photos' AND split_part(o.name,'/',1)=p_user::text)
      OR EXISTS (SELECT 1 FROM public.product_media_assets a
        WHERE a.owner_id=p_user AND a.bucket=o.bucket_id AND a.object_path=o.name)
      OR (o.bucket_id='find-private-images' AND EXISTS (
        SELECT 1 FROM public.find_image_assets a WHERE a.user_id=p_user
          AND o.name IN (a.staging_path,a.original_path,a.thumbnail_path)
      ))
    )
    ORDER BY o.bucket_id,o.name LIMIT 100
$$;

CREATE FUNCTION public.retry_account_deletion(p_user uuid, p_lease uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  UPDATE public.account_deletion_requests SET available_at=now()+interval '5 minutes',lease=NULL,lease_until=NULL
    WHERE user_id=p_user AND lease=p_lease
$$;

CREATE FUNCTION public.complete_account_deletion(p_user uuid,p_lease uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('account-deletion:'||p_user,0));
  PERFORM 1 FROM public.account_deletion_requests
    WHERE user_id=p_user AND lease=p_lease AND lease_until>now() FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  PERFORM 1 FROM auth.users WHERE id=p_user FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.account_deletion_files(p_user,p_lease))
    OR EXISTS (SELECT 1 FROM public.find_image_assets WHERE user_id=p_user AND upload_expires_at>now()) THEN
    RAISE EXCEPTION 'Account deletion files are pending';
  END IF;

  -- Break dependencies with RESTRICT before deleting the auth identity.
  DELETE FROM public.token_child_work WHERE job_id IN (SELECT id FROM public.token_jobs WHERE user_id=p_user);
  DELETE FROM public.token_entries WHERE user_id=p_user
    OR operation_id IN (SELECT id FROM public.token_jobs WHERE user_id=p_user);
  UPDATE public.token_entries SET actor=NULL WHERE actor=p_user;
  DELETE FROM public.token_jobs WHERE user_id=p_user;
  UPDATE public.token_policies SET actor=NULL WHERE actor=p_user;
  DELETE FROM public.user_place_save_sources WHERE user_id=p_user;
  DELETE FROM public.user_place_saves WHERE user_id=p_user;
  DELETE FROM public.user_imports WHERE user_id=p_user;
  -- Legacy videos without a collection can still be attached to a Create request.
  DELETE FROM public.videos v WHERE v.collection_id IS NULL
    AND EXISTS (SELECT 1 FROM public.ingest_requests i WHERE i.video_id=v.id AND i.user_id=p_user)
    AND NOT EXISTS (SELECT 1 FROM public.ingest_requests i WHERE i.video_id=v.id AND i.user_id<>p_user);
  DELETE FROM public.creator_library_memberships WHERE user_id=p_user;
  DELETE FROM public.product_media_assets WHERE owner_id=p_user;
  -- Find image assets and their private sources have references in both directions.
  UPDATE public.find_image_assets SET source_id=NULL, state='deleted' WHERE user_id=p_user;
  DELETE FROM public.content_sources WHERE owner_id=p_user;
  DELETE FROM public.find_image_assets WHERE user_id=p_user;

  DELETE FROM public.campaign_creator_eligibility WHERE user_id=p_user;
  DELETE FROM public.product_clicks WHERE user_id=p_user OR creator_id=p_user::text;
  DELETE FROM public.analytics_events WHERE actor_id=p_user OR creator_id=p_user;
  DELETE FROM public.analytics_events WHERE entity_id=p_user AND event_name='creator.profile_opened';

  -- Shared saved products remain usable after the originating account is gone.
  -- Remove references to the creator instead of deleting another user's list.
  UPDATE public.cart_items SET source_creator_id=NULL,source_collection_id=NULL,
    source_collection_product_tag_id=NULL
    WHERE source_creator_id=p_user OR source_collection_id IN (SELECT id FROM public.collections WHERE creator_id=p_user);
  WITH removed AS (
    DELETE FROM public.engagement_relationship_edges WHERE object_type='creator' AND object_id=p_user::text
    RETURNING user_id,edge_type,state
  ), changed AS (
    UPDATE public.users u SET following_count=greatest(u.following_count-1,0),counters_updated_at=now()
      FROM removed r WHERE r.user_id=u.id AND r.edge_type='FOLLOW' AND r.state='ACTIVE'
      RETURNING u.id,u.following_count
  )
  UPDATE public.engagement_counter_projections p SET value=c.following_count,updated_at=now()
    FROM changed c WHERE p.object_type='user' AND p.object_id=c.id::text AND p.counter_name='following';
  DELETE FROM public.engagement_counter_projections WHERE object_type IN ('creator','user') AND object_id=p_user::text;

  DELETE FROM auth.users WHERE id=p_user;

  UPDATE public.account_deletion_requests
    SET user_id=NULL,completed_at=clock_timestamp(),lease=NULL,lease_until=NULL
    WHERE user_id=p_user AND lease=p_lease;
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.request_account_deletion(uuid,text),
  public.claim_account_deletion(uuid), public.account_deletion_files(uuid,uuid),
  public.retry_account_deletion(uuid,uuid), public.complete_account_deletion(uuid,uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_account_deletion(uuid,text),
  public.claim_account_deletion(uuid), public.account_deletion_files(uuid,uuid),
  public.retry_account_deletion(uuid,uuid), public.complete_account_deletion(uuid,uuid)
  TO service_role;

COMMIT;
