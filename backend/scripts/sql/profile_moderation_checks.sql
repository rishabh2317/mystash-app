insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into public.users(id) select id from auth.users;
insert into public.collections(id,creator_id) values(gen_random_uuid(),'00000000-0000-0000-0000-000000000002');
create function pg_temp.follow_pair(a uuid,b uuid) returns void language sql as $$
  select public.engagement_commit_v1(jsonb_build_object('event_id',gen_random_uuid(),'interaction_type','follow','object_type','creator','object_id',b,'actor_user_id',a));
$$;
do $$
declare a uuid := '00000000-0000-0000-0000-000000000001'; b uuid := '00000000-0000-0000-0000-000000000002';
begin
  perform pg_temp.follow_pair(a,b);
  perform pg_temp.follow_pair(b,a);
  perform set_config('request.jwt.claim.sub',a::text,true);
  set local role authenticated;
  perform public.report_profile(b,'spam');
  perform public.report_profile(b,'spam');
  begin
    perform public.report_profile(a,'spam');
    raise exception 'self report accepted';
  exception when check_violation then null; end;
  perform public.set_profile_block(b,true);
  perform public.set_profile_block(b,true);
  assert exists(select from public.my_blocked_accounts(null) where id=b);
  assert not exists(select from public.collections);
  reset role;
  assert b=any(public.hidden_creator_ids(a));
  assert (select count(*)=1 from public.profile_reports);
  assert not exists(select from public.users where followers_count<>0 or following_count<>0);
  begin
    perform pg_temp.follow_pair(b,a);
    raise exception 'blocked follow accepted';
  exception when insufficient_privilege then null; end;
  assert not has_table_privilege('authenticated','public.profile_reports','SELECT');
  assert not has_function_privilege('anon','public.set_profile_block(uuid,boolean)','execute');
  perform public.set_profile_block(b,false);
  perform pg_temp.follow_pair(b,a);
  assert (select followers_count=1 from public.users where id=a);
end;
$$;
