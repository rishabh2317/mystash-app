-- psql -X -v ON_ERROR_STOP=1 -v run_id=UUID -v arm=current -v billing_scope=default
--      -v billing_month=YYYY-MM-01 -v currency=INR -f benchmark.sql
-- A manifest entry is closed by the operator only after terminal delivery, child-job
-- drain and verification that every participating API/worker had metering enabled.
begin transaction isolation level repeatable read read only;
with cohort as (
  select o.*, m.closed_at is not null and o.unresolved_attempts=0 as complete
  from public.finops_benchmark_members m join public.finops_operation_costs o on o.id=m.operation_id
  where m.run_id=:'run_id' and m.arm=:'arm'
)
select kind,source_type,action,user_id,grouping(kind,source_type,action,user_id) as grouping_id,
  count(*) admitted,count(*) filter(where complete) fully_costed,
  sum(unresolved_attempts) unresolved_attempts,sum(gross_usd) known_total_usd,
  count(allocated_infra_usd) operations_with_infra_allocation,sum(allocated_infra_usd) allocated_infra_usd,
  avg(gross_usd) filter(where complete) mean_usd,
  percentile_cont(.5) within group(order by gross_usd) filter(where complete) median_usd,
  percentile_cont(.95) within group(order by gross_usd) filter(where complete) p95_usd,
  max(gross_usd) filter(where complete) max_usd,
  count(*) filter(where outcome='empty') empty_count,count(*) filter(where saved_count>0) useful_count,
  case when bool_and(complete) then sum(gross_usd)/nullif(count(*) filter(where saved_count>0),0) end usd_per_useful,
  case when bool_and(complete) then sum(gross_usd)/nullif(count(distinct published_collection_id),0) end usd_per_publication
from cohort group by grouping sets ((kind,source_type),(kind,action),(user_id),());

select provider,count(*) operations_using_provider,sum(attempts) dispatches,sum(retry_attempts) retries,
  sum(unresolved_attempts) unresolved_attempts,sum(gross_usd) known_total_usd,
  avg(gross_usd) filter(where closed_at is not null and unresolved_attempts=0) mean_usd,
  percentile_cont(.5) within group(order by gross_usd) filter(where closed_at is not null and unresolved_attempts=0) median_usd,
  percentile_cont(.95) within group(order by gross_usd) filter(where closed_at is not null and unresolved_attempts=0) p95_usd,
  max(gross_usd) filter(where closed_at is not null and unresolved_attempts=0) max_usd
from public.finops_benchmark_members m join public.finops_operation_provider_costs p using(operation_id)
where run_id=:'run_id' and arm=:'arm' group by provider order by known_total_usd desc;

-- A parent workflow can include explicit edits or a publication child. Keep post-delivery
-- presentation separate. The workload-specific action report above never duplicates these costs.
with recursive workflow(root_id,id) as (
  select operation_id,operation_id from public.finops_benchmark_members where run_id=:'run_id' and arm=:'arm'
  union
  select w.root_id,c.id from workflow w join public.finops_operations c on c.parent_id=w.id
  where c.kind<>'presentation'
)
select root_id,sum(gross_usd) workflow_known_usd,sum(unresolved_attempts) workflow_unresolved_attempts
from workflow join public.finops_operation_costs using(id) group by root_id;

select stage,k.key as resource_or_cache_counter,sum(k.value::numeric) quantity
from public.finops_benchmark_members m join public.finops_events e using(operation_id)
cross join lateral jsonb_each_text(e.counters) k
where run_id=:'run_id' and arm=:'arm' and e.provider='local' and k.key not in ('sampled_process_cpu_us','sampled_rss_bytes')
group by stage,k.key;

select stage, count(*) spans, avg((counters->>'sampled_process_cpu_us')::numeric) mean_sampled_cpu_us,
  max((counters->>'sampled_rss_bytes')::numeric) peak_observed_process_rss_bytes
from public.finops_benchmark_members m join public.finops_events e using(operation_id)
where run_id=:'run_id' and arm=:'arm' and e.provider='local' and counters ? 'sampled_process_cpu_us'
group by stage;

select provider,stage,coalesce(returned_model,requested_model) model,count(*) dispatches,
  sum(gross_usd) known_total_usd,percentile_cont(.95) within group(order by duration_ms) p95_ms
from public.finops_benchmark_members m join public.finops_events e using(operation_id)
where run_id=:'run_id' and arm=:'arm' and provider<>'local'
group by provider,stage,coalesce(returned_model,requested_model);

-- Whole billing scope, not the benchmark cohort. Meter uses UTC usage month;
-- invoice timing differences and unknown attempts require investigation.
with metered as (
  select provider,u.key as unit,sum(u.value::numeric) app_units
  from public.finops_events e cross join lateral jsonb_each_text(e.units) u
  where billing_scope=:'billing_scope' and (started_at at time zone 'UTC')>=:'billing_month'::date
    and (started_at at time zone 'UTC')<:'billing_month'::date + interval '1 month'
  group by provider,u.key
), exported as (
  select provider,unit,sum(quantity) export_units,sum(net_amount) billed_amount
  from public.finops_billing_lines where billing_scope=:'billing_scope' and billing_month=:'billing_month'::date
    and currency=:'currency' group by provider,unit
)
select provider,unit,app_units,export_units,coalesce(app_units,0)-coalesce(export_units,0) as unit_delta,
  billed_amount,case when export_units is not null then :'currency' end currency,
  case when app_units is null then 'export_only' when export_units is null then 'meter_only'
       when app_units<>export_units then 'variance' else 'matched' end reconciliation_state
from metered full join exported using(provider,unit) order by provider,unit;
commit;
