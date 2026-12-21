BEGIN;
-- Hints only. No claims, payloads, user identifiers or mutations. The original
-- claim functions still own eligibility, leases, fencing and attempt limits.
CREATE OR REPLACE FUNCTION public.worker_due_hints()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'create', EXISTS (SELECT FROM public.create_dispatch
      WHERE state = 'pending' AND next_delivery <= now()),
    'outbox', EXISTS (SELECT FROM public.notification_outbox
      WHERE status IN ('pending','claimed') AND available_at <= now()),
    'push', EXISTS (SELECT FROM public.notification_deliveries
      WHERE provider = 'expo' AND status IN ('pending','retry_scheduled','dispatching')
        AND available_at <= now() AND send_deadline > now()),
    'campaign', EXISTS (SELECT FROM public.notification_campaigns
      WHERE status IN ('queued','fanout')),
    'offer', EXISTS (SELECT FROM public.find_offer_decisions
      WHERE status = 'pending' AND due_at <= now())
  );
$$;
REVOKE ALL ON FUNCTION public.worker_due_hints() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.worker_due_hints() TO service_role;
COMMIT;
