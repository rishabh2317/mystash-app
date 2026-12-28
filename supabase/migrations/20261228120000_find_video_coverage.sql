begin;
-- Keep one current lease-owned report, including searches with no product rows.
alter table public.content_source_import_progress
  add column video_coverage jsonb check (jsonb_typeof(video_coverage)='object' and pg_column_size(video_coverage)<4096);

-- Estimate headroom from the same receipts and pinned quote as settlement.
-- This is an admission check, never a second reservation or debit.
create function public.find_video_remaining_micros(p_op uuid) returns bigint
language sql stable security invoker set search_path=public,pg_temp as $$
  with recursive tree(id) as (
    select id from finops_operations where id=p_op and kind in ('find','background')
    union select c.id from tree t join finops_operations c on c.parent_id=t.id
      where c.kind<>'presentation' and not exists(select from token_jobs j where j.id=c.id)
  ), budget as (
    select case when j.id is null then 10000
      when j.state='reserved' and j.expires_at>now() then floor(j.quote::numeric*p.allowance_usd_micros/p.allowance)
      else 0 end micros, coalesce(j.receipt_after,'-infinity'::timestamptz) since
    from tree t left join token_jobs j on j.id=t.id left join token_policies p on p.version=j.policy
    where t.id=p_op
  )
  select case when count(*) filter(where e.id is not null and not coalesce(e.complete,false))>0 then 0
    else greatest(0, b.micros-ceil(coalesce(sum(e.gross_usd),0)*1000000))::bigint end
  from budget b cross join tree t left join finops_attempt_costs e on e.operation_id=t.id
    and e.provider<>'local' and e.started_at>=b.since
  group by b.micros
$$;
revoke all on function public.find_video_remaining_micros(uuid) from public,anon,authenticated;
grant execute on function public.find_video_remaining_micros(uuid) to service_role;
commit;
