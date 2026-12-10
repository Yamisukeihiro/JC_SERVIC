\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role anon;
do $$begin
 begin perform public.jc_create_customer_v2(gen_random_uuid(),'CI',null);raise exception 'Anonymous contact creation allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 begin perform public.jc_create_customer_v2(gen_random_uuid(),'CI',null);raise exception 'Operator contact creation allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_create_customer('CI','');raise exception 'Legacy empty contact accepted';exception when check_violation then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare c uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); d date:=(now() at time zone 'UTC')::date;
begin
 if public.jc_create_customer_v2(c,'CI sans téléphone',null)<>c or public.jc_create_customer_v2(c,'CI sans téléphone','')<>c then raise exception 'Contact retry';end if;
 if (select phone from public.jc_customers where id=c) is distinct from '' then raise exception 'Invented phone';end if;
 begin perform public.jc_create_customer_v2(c,'Autre',null);raise exception 'Changed request accepted';exception when raise_exception then if sqlerrm<>'Request already used' then raise;end if;end;
 begin perform public.jc_create_customer_v2(gen_random_uuid(),'CI','70000000');raise exception 'Invalid contact accepted';exception when raise_exception then if sqlerrm<>'Invalid contact' then raise;end if;end;
 perform public.jc_create_manual_v2(s,p,c,'CI',d,d+30);
 perform public.jc_activate_period_v2(p);
 perform set_config('jc.test.v2_subscription',s::text,true);
 perform set_config('jc.test.v2_period',p::text,true);
end$$;
reset role;
do $$declare s uuid:=current_setting('jc.test.v2_subscription')::uuid; p uuid:=current_setting('jc.test.v2_period')::uuid; svc uuid; plan uuid; d date:=(now() at time zone 'UTC')::date;
begin
 insert into jc_private.services_v2(name) values('CI') returning id into svc;
 insert into jc_private.plans_v2(service_id,label,days,price_xof,version) values(svc,'365 jours',365,5000,1) returning id into plan;
 begin insert into jc_private.plans_v2(service_id,label,months,days,price_xof,version) values(svc,'Ambigu',12,365,5000,1);raise exception 'Ambiguous duration accepted';exception when check_violation then null;end;
 begin update jc_private.plans_v2 set price_xof=6000 where id=plan;raise exception 'Plan price mutated';exception when raise_exception then if sqlerrm<>'Plan versions are immutable' then raise;end if;end;
 update jc_private.plans_v2 set active=false where id=plan;
 begin delete from jc_private.plans_v2 where id=plan;raise exception 'Plan deleted';exception when raise_exception then if sqlerrm<>'Plan versions are immutable' then raise;end if;end;
 begin delete from jc_private.subscription_events_v2 where subscription_id=s;raise exception 'Events deleted';exception when raise_exception then if sqlerrm<>'History is append-only' then raise;end if;end;
 begin update jc_private.subscription_periods_v2 set activation_state='pending',activated_at=null,activated_by=null where id=p;raise exception 'Activation erased';exception when raise_exception then if sqlerrm<>'Activation history is immutable' then raise;end if;end;
 begin insert into jc_private.subscription_periods_v2(subscription_id,starts_on,ends_on) values(s,d+10,d+40);raise exception 'Overlap accepted';exception when raise_exception then if sqlerrm<>'Overlapping subscription periods' then raise;end if;end;
 begin delete from jc_private.subscription_periods_v2 where id=p;raise exception 'Period deleted';exception when raise_exception then if sqlerrm<>'Periods cannot be deleted' then raise;end if;end;
 if exists(select 1 from public.jc_payments) then raise exception 'Fictitious payment';end if;
end$$;
rollback;
