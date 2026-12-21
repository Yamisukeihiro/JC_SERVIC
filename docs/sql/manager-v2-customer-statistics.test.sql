\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values
 ('00000000-0000-0000-0000-000000000001','owner'),
 ('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role anon;
do $$begin
  begin perform public.jc_customer_statistics_v2(2020);
    raise exception 'Anonymous statistics access';
  exception when insufficient_privilege then null; end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
  begin perform public.jc_customer_statistics_v2(2020);
    raise exception 'Operator statistics access';
  exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  begin perform public.jc_customer_statistics_v2(null);
    raise exception 'Null year accepted';
  exception when invalid_parameter_value then null; end;
  begin perform public.jc_customer_statistics_v2(2101);
    raise exception 'Future year accepted';
  exception when invalid_parameter_value then null; end;
end$$;
reset role;
do $$
declare
  yr int := extract(year from (now() at time zone 'UTC'))::int - 1;
  jan date := make_date(yr,1,1); feb date := make_date(yr,2,1); mar date := make_date(yr,3,1);
  u uuid := '00000000-0000-0000-0000-000000000001';
  ca uuid := gen_random_uuid(); cb uuid := gen_random_uuid(); cc uuid := gen_random_uuid(); cd uuid := gen_random_uuid();
  a uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); d uuid := gen_random_uuid();
  p uuid := gen_random_uuid();
  before_data jsonb; after_data jsonb; old_month jsonb; new_month jsonb;
  i int;
begin
  -- The fixture uses a completed year and compares deltas, so other rows cannot
  -- accidentally make a passing test dependent on the contents of the CI DB.
  before_data := public.jc_customer_statistics_v2(yr);
  insert into public.jc_customers(id,name,phone,created_by) values
    (ca,'Stat A','',u),(cb,'Stat B','',u),(cc,'Stat C','',u),(cd,'Stat D','',u);
  insert into jc_private.subscriptions_v2(id,customer_id,historical_label,source,state) values
    (a,ca,'A1','manual','open'),(a2,ca,'A2','manual','open'),
    (b,cb,'B','manual','open'),(c,cc,'C','manual','cancelled'),(d,cd,'D','manual','archived');
  insert into jc_private.subscription_periods_v2(id,subscription_id,starts_on,ends_on,activation_state,activated_at,activated_by)
    values(p,a,jan,feb,'activated',jan::timestamp at time zone 'UTC',u),
      (gen_random_uuid(),a2,jan+2,feb,'activated',jan::timestamp at time zone 'UTC',u),
      (gen_random_uuid(),d,jan,jan+15,'activated',jan::timestamp at time zone 'UTC',u);
  insert into jc_private.subscription_periods_v2(id,subscription_id,previous_period_id,starts_on,ends_on,activation_state,activated_at,activated_by)
    values(gen_random_uuid(),a,p,feb,mar+15,'activated',feb::timestamp at time zone 'UTC',u);
  insert into jc_private.subscription_periods_v2(subscription_id,starts_on,ends_on,activation_state)
    values(b,feb,mar,'pending'),(c,jan,feb,'cancelled');
  after_data := public.jc_customer_statistics_v2(yr);
  if jsonb_array_length(after_data->'months') <> 13 or after_data->'months'->0->>'month' <> ((yr-1)::text||'-12')
    then raise exception 'Annual series or previous December missing'; end if;
  for i in 1..3 loop
    old_month := before_data->'months'->i;
    new_month := after_data->'months'->i;
    if (new_month->>'customers')::int - (old_month->>'customers')::int <> (array[2,2,0])[i]
      or (new_month->>'new_customers')::int - (old_month->>'new_customers')::int <> (array[2,1,0])[i]
      or (new_month->>'renewed')::int - (old_month->>'renewed')::int <> (array[0,1,0])[i]
      or (new_month->>'covered')::int - (old_month->>'covered')::int <> (array[2,1,1])[i]
      then raise exception 'Unexpected month %: old %, new %',i,old_month,new_month; end if;
  end loop;
  if after_data::text like '%Stat A%' then raise exception 'PII in statistics'; end if;
end$$;
rollback;
