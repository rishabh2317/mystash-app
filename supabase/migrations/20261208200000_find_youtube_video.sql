BEGIN;
-- A durable dispatch receipt, never a user-facing or shared evidence store.
CREATE TABLE public.find_youtube_video_receipts (
  import_id uuid PRIMARY KEY REFERENCES public.user_imports ON DELETE CASCADE,
  phase text NOT NULL CHECK (phase IN ('downloading','dispatched','finished')),
  observations jsonb
);
ALTER TABLE public.find_youtube_video_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.find_youtube_video_receipts FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.find_youtube_video_step(p_import uuid,p_source uuid,p_attempt uuid,
  p_step text,p_observations jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE receipt public.find_youtube_video_receipts%ROWTYPE;
BEGIN
  PERFORM public.import_work_assert();
  IF NOT public.import_work_current(p_source,p_attempt) OR NOT EXISTS (
    SELECT 1 FROM public.user_imports WHERE id=p_import AND content_source_id=p_source
      AND hidden_at IS NULL AND platform='youtube'
  ) THEN RAISE EXCEPTION 'Inactive YouTube Find'; END IF;
  IF p_step='start' THEN
    INSERT INTO public.find_youtube_video_receipts VALUES(p_import,'downloading',NULL)
      ON CONFLICT DO NOTHING;
    IF FOUND THEN RETURN '{"action":"download"}'; END IF;
    SELECT * INTO receipt FROM public.find_youtube_video_receipts WHERE import_id=p_import;
    RETURN jsonb_build_object('action','replay','observations',receipt.observations);
  ELSIF p_step='downloaded' THEN
    DELETE FROM public.find_youtube_video_receipts WHERE import_id=p_import AND phase='downloading';
  ELSIF p_step='dispatch' THEN
    UPDATE public.find_youtube_video_receipts SET phase='dispatched'
      WHERE import_id=p_import AND phase='downloading';
  ELSIF p_step='finish' AND jsonb_typeof(p_observations)='array'
      AND octet_length(p_observations::text)<=32768 THEN
    UPDATE public.find_youtube_video_receipts SET phase='finished', observations=p_observations
      WHERE import_id=p_import AND phase='dispatched';
  ELSE RAISE EXCEPTION 'Invalid video step';
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stale video step'; END IF;
  RETURN '{"action":"ok"}';
END $$;
REVOKE ALL ON FUNCTION public.find_youtube_video_step(uuid,uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_youtube_video_step(uuid,uuid,uuid,text,jsonb) TO service_role;
INSERT INTO public.finops_prices
SELECT billing_scope,provider,model,'direct_video_input_' || dimension,effective_at,usd_per_unit
FROM public.finops_prices CROSS JOIN unnest(ARRAY['text','audio','video','image']) AS dimension
WHERE billing_scope='default' AND provider='gemini' AND model='gemini-3.5-flash-lite' AND unit='input'
AND effective_at='2026-12-08 00:00:00+00' ON CONFLICT DO NOTHING;
COMMIT;
