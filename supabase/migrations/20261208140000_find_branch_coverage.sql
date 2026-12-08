BEGIN;
ALTER TABLE public.content_source_import_progress
  ADD COLUMN product_requested boolean NOT NULL DEFAULT true,
  ADD COLUMN place_requested boolean NOT NULL DEFAULT true;

-- Invalidate any dispatch acknowledgement currently in flight for the old revision.
CREATE FUNCTION public.find_redispatch_intent() RETURNS trigger LANGUAGE plpgsql
SET search_path=public,pg_temp AS $$
BEGIN
  UPDATE share_acceptance_receipts SET dispatch_pending=true,dispatch_after=now(),dispatch_lease=NULL
    WHERE user_id=NEW.user_id AND import_id=NEW.id;
  RETURN NEW;
END $$;
CREATE TRIGGER find_redispatch_intent AFTER UPDATE OF intent_revision ON public.user_imports
FOR EACH ROW WHEN (NEW.intent_revision<>OLD.intent_revision) EXECUTE FUNCTION public.find_redispatch_intent();
REVOKE ALL ON FUNCTION public.find_redispatch_intent() FROM PUBLIC,anon,authenticated;
COMMIT;
