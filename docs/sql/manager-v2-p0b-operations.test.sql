\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role anon;
do $$begin
 begin perform public.jc_activate_period_v2(gen_random_uuid());raise exception 'Anonymous activation allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 begin perform public.jc_create_manual_v2(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'CI',current_date,current_date+30);raise exception 'Operator creation allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_activate_period_v2(gen_random_uuid());raise exception 'Operator activation allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_renew_manual_v2(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),current_date,current_date+30);raise exception 'Operator renewal allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$begin
 begin perform public.jc_activate_period_v2(gen_random_uuid());raise exception 'Nonstaff activation allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"aal":"aal1","is_anonymous":true}',true);
do $$begin
 begin perform public.jc_activate_period_v2(gen_random_uuid());raise exception 'Anonymous session allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $$declare c uuid; s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); d date:=(now() at time zone 'UTC')::date;
begin
 c:=public.jc_create_customer('Client CI V2','+22670000000');
 if public.jc_create_manual_v2(s,p,c,'Netflix CI',d,d+30)<>s or public.jc_create_manual_v2(s,p,c,'Netflix CI',d,d+30)<>s then raise exception 'Creation idempotence'; end if;
 begin perform public.jc_create_manual_v2(s,p,c,'Changed',d,d+30);raise exception 'Request changed';exception when raise_exception then if sqlerrm<>'Request already used' then raise;end if;end;
 if public.jc_activate_period_v2(p)<>p or public.jc_activate_period_v2(p)<>p then raise exception 'Activation idempotence';end if;
 begin perform public.jc_renew_manual_v2(s,p,r,d+29,d+60);raise exception 'Overlap accepted';exception when raise_exception then if sqlerrm<>'Invalid renewal' then raise;end if;end;
 if public.jc_renew_manual_v2(s,p,r,d+30,d+60)<>r or public.jc_renew_manual_v2(s,p,r,d+30,d+60)<>r then raise exception 'Renewal idempotence';end if;
 perform set_config('jc.test.v2_subscription',s::text,true);
 begin perform * from jc_private.subscriptions_v2;raise exception 'Private direct read allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
do $$declare s uuid:=current_setting('jc.test.v2_subscription')::uuid;
begin
 if (select count(*) from jc_private.subscription_periods_v2 where subscription_id=s)<>2 then raise exception 'Period count';end if;
 if (select count(*) from jc_private.subscription_events_v2 where subscription_id=s)<>3 then raise exception 'Event count';end if;
 if (select count(*) from jc_private.subscription_periods_v2 where subscription_id=s and activation_state='activated')<>1 then raise exception 'Activation count';end if;
 if exists(select 1 from public.jc_payments) or exists(select 1 from public.jc_orders) then raise exception 'Fictitious sales or payments';end if;
end$$;
rollback;
