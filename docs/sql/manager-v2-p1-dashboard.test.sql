\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role anon;
do $anon$begin
 begin perform public.jc_dashboard_v2();raise exception 'Anonymous dashboard allowed';exception when insufficient_privilege then null;end;
end $anon$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $operator$begin
 begin perform public.jc_dashboard_v2();raise exception 'Operator dashboard allowed';exception when insufficient_privilege then null;end;
end $operator$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $dashboard_test$
declare c uuid; s uuid; p uuid; d date:=(now() at time zone 'UTC')::date; x jsonb;
begin
 c:=public.jc_create_customer_v2(gen_random_uuid(),'Dashboard CI',null);
 s:=gen_random_uuid();p:=gen_random_uuid();perform public.jc_create_manual_v2(s,p,c,'Due',d-10,d+1);perform public.jc_activate_period_v2(p);
 s:=gen_random_uuid();p:=gen_random_uuid();perform public.jc_create_manual_v2(s,p,c,'Active',d-10,d+30);perform public.jc_activate_period_v2(p);
 perform public.jc_create_manual_v2(gen_random_uuid(),gen_random_uuid(),c,'Expired',d-30,d);
 perform public.jc_create_manual_v2(gen_random_uuid(),gen_random_uuid(),c,'Planned',d+2,d+32);
 perform public.jc_create_manual_v2(gen_random_uuid(),gen_random_uuid(),c,'Pending',d,d+30);
 x:=public.jc_dashboard_v2();
 if (x->'counts'->>'total')::int<>5 or (x->'counts'->>'active')::int<>2 or (x->'counts'->>'due_soon')::int<>1 or (x->'counts'->>'expired')::int<>1 or (x->'counts'->>'planned')::int<>1 or (x->'counts'->>'pending_activation')::int<>1 or (x->'counts'->>'customers')::int<>1 then raise exception 'Dashboard counts mismatch';end if;
 if (x->'upcoming'->>'within_one_day')::int<>1 or (x->'upcoming'->>'within_three_days')::int<>1 or (x->'upcoming'->>'within_seven_days')::int<>1 then raise exception 'Reminder thresholds mismatch';end if;
 if (x->'finance'->>'store_verified')::int<>0 or (x->'finance'->>'manual_verified')::int<>0 or (x->'finance'->>'unknown_price_periods')::int<>5 or (x->'finance'->>'unallocated_periods')::int<>5 then raise exception 'Unverified finance inferred';end if;
 if (public.jc_list_subscriptions_v2('','active',0)->>'count')::int<>(x->'counts'->>'active')::int then raise exception 'Dashboard register mismatch';end if;
end $dashboard_test$;
rollback;
