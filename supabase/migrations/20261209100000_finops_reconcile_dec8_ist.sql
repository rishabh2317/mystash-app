-- Receipts from December 8 IST before the original UTC seed boundary.
-- OpenAI rates match this billing scope's existing operator-verified tariff rows.
-- India Maps gross first paid tier: https://developers.google.com/maps/billing-and-pricing/india
begin;
insert into public.finops_prices (billing_scope,provider,model,unit,effective_at,usd_per_unit)
select 'default',provider,model,unit,timestamptz '2026-12-07 18:30:00+00',rate
from (values
  ('openai','gpt-6-luna','input',0.0000001),
  ('openai','gpt-6-luna','cached',0.00000001),
  ('openai','gpt-6-luna','output',0.0000005),
  ('places','','2DB9-E41E-AC2A',0.0096)
) tariff(provider,model,unit,rate)
on conflict do nothing;

-- Re-run the existing snapshot trigger only for incomplete observed receipts.
-- Unknown attempts, completed snapshots and invoice lines are untouched.
update public.finops_events set units=units
where billing_scope='default' and state='observed' and not price_complete
  and started_at >= timestamptz '2026-12-07 18:30:00+00'
  and started_at < timestamptz '2026-12-08 00:00:00+00'
  and ((provider='places' and stage='venue_search' and units ? '2DB9-E41E-AC2A')
    or (provider='openai' and stage='reasoner' and coalesce(returned_model,requested_model)='gpt-6-luna'));
commit;
