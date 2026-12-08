BEGIN;

-- Workers can only observe a committed import, receipt and intent revision together.
CREATE FUNCTION public.share_accept_with_intent(
  p_user uuid, p_capture uuid, p_digest text, p_url text, p_dedupe text,
  p_platform text, p_external text, p_media_kind text, p_pipeline text,
  p_kind text, p_note text, p_revision integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  receipt jsonb;
  intent jsonb;
BEGIN
  receipt := public.share_accept(p_user, p_capture, p_digest, p_url, p_dedupe,
    p_platform, p_external, p_media_kind, p_pipeline);
  intent := public.share_capture_intent(p_user, p_capture, p_kind, p_note, p_revision);
  RETURN receipt || jsonb_build_object('intent', intent);
END $$;

REVOKE ALL ON FUNCTION public.share_accept_with_intent(uuid,uuid,text,text,text,text,text,text,text,text,text,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.share_accept_with_intent(uuid,uuid,text,text,text,text,text,text,text,text,text,integer)
  TO service_role;
COMMIT;
