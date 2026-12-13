-- Private display projection. Operational receipts and administrator notes stay server-side.
create index token_activation_by_owner on public.token_entries(user_id,id) where reason='pilot_activation';

create function public.token_activity_page(p_user uuid, p_filter text, p_before bigint, p_limit integer)
returns table(id text, happened_at timestamptz, title text, amount bigint, recharge boolean)
language sql stable security invoker set search_path=pg_catalog,public as $$
  select e.id::text, e.created_at,
    case e.reason
      when 'pilot_activation' then 'Starting balance'
      when 'initial_allowance' then 'Starting balance'
      when 'periodic_refill' then 'Daily recharge'
      when 'admin_topup' then 'Token top-up'
      when 'reservation' then case when o.kind='create' then 'Create reservation'
        when o.capture_channel='screenshot' then 'Screenshot Find'
        when o.capture_channel='camera' then 'Camera Find'
        when o.capture_channel='gallery' then 'Gallery Find'
        when o.source_type='image' then 'Image Find' else 'Link Find' end
      when 'released' then 'Reservation released'
      when 'settled' then 'Unused tokens returned'
      else 'Balance adjustment' end,
    delta.amount, e.reason in ('pilot_activation','initial_allowance','periodic_refill','admin_topup')
  from public.token_wallets w join public.token_entries e on e.user_id=w.user_id
  left join public.finops_operations o on o.id=e.operation_id and o.user_id=w.user_id
  -- Activation resets a simulated wallet. Display its real opening balance,
  -- including retained grants, rather than its adjustment against simulated spending.
  cross join lateral (select case when e.reason='pilot_activation' then
    (select sum(p.daily_delta+p.extra_delta)::bigint from public.token_entries p
      where p.user_id=e.user_id and p.id<=e.id)
    else e.daily_delta+e.extra_delta end as amount) delta
  where w.user_id=p_user and w.mode='enforce'
    and e.id >= coalesce((select max(a.id) from public.token_entries a
      where a.user_id=p_user and a.reason='pilot_activation'),0)
    and (p_before is null or e.id<p_before) and delta.amount<>0
    and (p_filter='all' or (p_filter='finds' and o.kind='find')
      or (p_filter='recharges' and e.reason in ('pilot_activation','initial_allowance','periodic_refill','admin_topup')))
  order by e.id desc limit least(greatest(p_limit,1),51)
$$;
revoke all on function public.token_activity_page(uuid,text,bigint,integer) from public, anon, authenticated;
grant execute on function public.token_activity_page(uuid,text,bigint,integer) to service_role;
