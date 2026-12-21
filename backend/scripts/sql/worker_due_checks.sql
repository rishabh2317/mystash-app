-- Run only on the throwaway notifications cluster after the inbox and push tests.
CREATE TABLE public.create_dispatch(state text, next_delivery timestamptz);
CREATE TABLE public.find_offer_decisions(status text, due_at timestamptz);
\ir ../../../supabase/migrations/20261220190000_worker_due_hints.sql
\ir ../../../supabase/migrations/20261221000000_worker_wake_events.sql

SELECT t.check(has_function_privilege('service_role','public.worker_due_hints()', 'EXECUTE')
 AND NOT has_function_privilege('authenticated','public.worker_due_hints()', 'EXECUTE')
 AND NOT has_function_privilege('anon','public.worker_due_hints()', 'EXECUTE'), 'worker hints are service only');

TRUNCATE public.notification_outbox, public.notification_deliveries, public.notification_campaigns CASCADE;
DO $$
DECLARE u uuid := t.user_();
BEGIN
  PERFORM t.register(u,gen_random_uuid(),'ExponentPushToken[worker-hints]');
  PERFORM t.mat(u,t.render('ingest.failed','task'),t.push('task'));
  UPDATE public.notification_deliveries SET status='retry_scheduled', available_at=now()+interval '5 seconds';
  INSERT INTO public.notification_outbox(event_type,idempotency_key,recipient_user_id,occurred_at,status,available_at,lease_token,lease_until)
    VALUES ('ingest.failed','due-check',u,now(),'claimed',now()+interval '5 seconds',gen_random_uuid(),now()+interval '5 seconds');
  INSERT INTO public.create_dispatch VALUES ('pending', now()+interval '5 seconds');
  INSERT INTO public.find_offer_decisions VALUES ('pending', now()+interval '5 seconds');
  PERFORM t.check(worker_due_hints() = '{"create":false,"offer":false,"campaign":false,"push":false,"outbox":false}', 'future retries and active leases stay asleep');
  UPDATE public.notification_outbox SET available_at=now(),lease_until=now() WHERE status='claimed';
  UPDATE public.notification_deliveries SET available_at=now();
  INSERT INTO public.notification_campaigns(name,title,body,deep_link,audience,occurred_at)
    VALUES ('Test','Example','Body','/test','all_active',now());
  UPDATE public.create_dispatch SET next_delivery=now();
  UPDATE public.find_offer_decisions SET due_at=now();
  PERFORM t.check(worker_due_hints() = '{"create":true,"offer":true,"campaign":true,"push":true,"outbox":true}', 'all five queues signal due work including expired leases');
  PERFORM t.check((SELECT count(*) FROM notification_claim_outbox(100,60,10))=1
    AND (SELECT count(*) FROM notification_claim_push_deliveries('expo',100,60,10))=1, 'hint reads leave both claims intact');
  PERFORM t.check(worker_due_hints() @> '{"outbox":false,"push":false}', 'claimed rows no longer signal');
END $$;
