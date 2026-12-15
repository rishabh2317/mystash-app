-- Run only in a disposable database after applying the repository migrations.
BEGIN;

INSERT INTO auth.users(id,email) VALUES
 ('e1111111-0000-4000-8000-000000000001','delete@example.test'),
 ('e1111111-0000-4000-8000-000000000002','keep@example.test');

INSERT INTO public.users(id,username,display_name,account_status) VALUES
 ('e1111111-0000-4000-8000-000000000001','delete_test','Delete Test','ACTIVE'),
 ('e1111111-0000-4000-8000-000000000002','keep_test','Keep Test','ACTIVE');

INSERT INTO auth.sessions(user_id) VALUES ('e1111111-0000-4000-8000-000000000001');

INSERT INTO public.collections(id,creator_id,title,slug,status,visibility)
 VALUES ('e1111111-0000-4000-8000-000000000011','e1111111-0000-4000-8000-000000000001',
   'Account deletion fixture','account-deletion-fixture','published','public');

INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES
 ('profile-photos','e1111111-0000-4000-8000-000000000001/avatar.jpg','e1111111-0000-4000-8000-000000000001'),
 ('profile-photos','e1111111-0000-4000-8000-000000000002/avatar.jpg','e1111111-0000-4000-8000-000000000002');

INSERT INTO public.find_image_assets(id,user_id,capture_id,request_digest,expected_digest,expected_size,mime,
 staging_path,original_path,thumbnail_path)
 VALUES ('e1111111-0000-4000-8000-000000000012','e1111111-0000-4000-8000-000000000001',gen_random_uuid(),
   repeat('a',64),repeat('a',64),10,'image/jpeg','delete/staging','delete/original','delete/thumbnail');
INSERT INTO public.content_sources(id,platform,external_id,media_kind,processing_status,pipeline_version,owner_id,private_media_id)
 VALUES ('e1111111-0000-4000-8000-000000000013','image','account-deletion-fixture','IMAGE','READY','test',
   'e1111111-0000-4000-8000-000000000001','e1111111-0000-4000-8000-000000000012');
UPDATE public.find_image_assets SET source_id='e1111111-0000-4000-8000-000000000013'
 WHERE id='e1111111-0000-4000-8000-000000000012';
INSERT INTO public.token_policies(allowance,allowance_usd_micros,refill_seconds,find_quote,create_quote,actor)
 VALUES (100,100,86400,2,3,'e1111111-0000-4000-8000-000000000001');
SELECT public.token_enroll('e1111111-0000-4000-8000-000000000001',(SELECT max(version) FROM public.token_policies),
 'enforce','e1111111-0000-4000-8000-000000000001');

DO $$
DECLARE
  target uuid := 'e1111111-0000-4000-8000-000000000001';
  other_user uuid := 'e1111111-0000-4000-8000-000000000002';
  claim uuid := gen_random_uuid();
  receipt text := repeat('a',64);
BEGIN
  IF NOT public.request_account_deletion(target,receipt) THEN RAISE EXCEPTION 'request failed'; END IF;
  IF NOT public.request_account_deletion(target,receipt) THEN RAISE EXCEPTION 'request is not idempotent'; END IF;
  IF public.request_account_deletion(target,repeat('b',64)) THEN RAISE EXCEPTION 'receipt was replaced'; END IF;

  PERFORM set_config('request.jwt.claim.sub',target::text,true);
  IF public.mystash_session_allowed() THEN RAISE EXCEPTION 'request did not fence the session'; END IF;
  IF EXISTS (SELECT 1 FROM auth.sessions WHERE user_id=target) THEN RAISE EXCEPTION 'session survived'; END IF;
  IF EXISTS (SELECT 1 FROM public.collections WHERE creator_id=target AND (deleted_at IS NULL OR feed_eligible)) THEN
    RAISE EXCEPTION 'a collection is still visible';
  END IF;
  BEGIN
    UPDATE public.users SET account_status='ACTIVE',deleted_at=NULL WHERE id=target;
    RAISE EXCEPTION 'pending account could be restored';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    NULL;
  END;

  IF (SELECT count(*) FROM public.claim_account_deletion(claim))<>0 THEN RAISE EXCEPTION 'live signed upload was ignored'; END IF;
  UPDATE public.find_image_assets SET upload_expires_at=now()-interval '1 second' WHERE user_id=target;
  IF (SELECT count(*) FROM public.claim_account_deletion(claim))<>1 THEN RAISE EXCEPTION 'request not queued'; END IF;
  IF (SELECT count(*) FROM public.claim_account_deletion(gen_random_uuid()))<>0 THEN RAISE EXCEPTION 'duplicate claim'; END IF;
  IF (SELECT count(*) FROM public.account_deletion_files(target,claim))<>1 THEN RAISE EXCEPTION 'wrong storage scope'; END IF;
  IF public.complete_account_deletion(target,gen_random_uuid()) THEN RAISE EXCEPTION 'invalid lease completed job'; END IF;
  BEGIN
    PERFORM public.complete_account_deletion(target,claim);
    RAISE EXCEPTION 'pending storage was ignored' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    NULL;
  END;

  -- This stands in for the storage service removing the object and its catalog entry.
  DELETE FROM storage.objects WHERE owner_id=target::text;
  IF NOT public.complete_account_deletion(target,claim) THEN RAISE EXCEPTION 'purge failed'; END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id=target)
    OR EXISTS (SELECT 1 FROM public.users WHERE id=target)
    OR EXISTS (SELECT 1 FROM public.collections WHERE creator_id=target)
    OR EXISTS (SELECT 1 FROM public.find_image_assets WHERE user_id=target)
    OR EXISTS (SELECT 1 FROM public.content_sources WHERE owner_id=target)
    OR EXISTS (SELECT 1 FROM public.token_entries WHERE user_id=target OR actor=target)
    OR EXISTS (SELECT 1 FROM public.token_policies WHERE actor=target) THEN
    RAISE EXCEPTION 'identity/profile/collection survived the purge';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id=other_user)
    OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE owner_id=other_user::text) THEN
    RAISE EXCEPTION 'unrelated account data was changed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.account_deletion_requests
    WHERE receipt_hash=receipt AND user_id IS NULL AND completed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'anonymous completion receipt missing';
  END IF;
END $$;

SELECT 'PASS request, visibility, auth fencing, exclusive claim, storage guard and permanent purge';
ROLLBACK;
