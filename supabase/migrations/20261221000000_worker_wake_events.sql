BEGIN;
SET LOCAL lock_timeout = '2s';
-- Queue name only. No row IDs, URLs, account data or payloads. A committed
-- change is a hint, never permission to process unclaimed work.
CREATE OR REPLACE FUNCTION public.signal_worker_due() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  PERFORM pg_notify('mystash_due', TG_ARGV[0]);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.signal_worker_due() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER wake_create AFTER INSERT OR UPDATE OF state,next_delivery ON public.create_dispatch
  FOR EACH ROW WHEN (NEW.state='pending' AND NEW.next_delivery<=now())
  EXECUTE FUNCTION public.signal_worker_due('create');
CREATE OR REPLACE TRIGGER wake_inbox AFTER INSERT OR UPDATE OF status,available_at ON public.notification_outbox
  FOR EACH ROW WHEN (NEW.status IN ('pending','claimed') AND NEW.available_at<=now())
  EXECUTE FUNCTION public.signal_worker_due('outbox');
CREATE OR REPLACE TRIGGER wake_push AFTER INSERT OR UPDATE OF status,available_at ON public.notification_deliveries
  FOR EACH ROW WHEN (NEW.provider='expo' AND NEW.status IN ('pending','retry_scheduled','dispatching')
    AND NEW.available_at<=now() AND NEW.send_deadline>now())
  EXECUTE FUNCTION public.signal_worker_due('push');
CREATE OR REPLACE TRIGGER wake_campaign AFTER INSERT OR UPDATE OF status ON public.notification_campaigns
  FOR EACH ROW WHEN (NEW.status IN ('queued','fanout'))
  EXECUTE FUNCTION public.signal_worker_due('campaign');
CREATE OR REPLACE TRIGGER wake_offer AFTER INSERT OR UPDATE OF status,due_at ON public.find_offer_decisions
  FOR EACH ROW WHEN (NEW.status='pending' AND NEW.due_at<=now())
  EXECUTE FUNCTION public.signal_worker_due('offer');
COMMIT;
