\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role anon;
do $$begin
 begin perform public.jc_archive_subscription_v2(gen_random_uuid());raise exception 'Anonymous archive allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_archive_customer_v2(gen_random_uuid());raise exception 'Anonymous client archive allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 begin perform public.jc_archive_subscription_v2(gen_random_uuid());raise exception 'Operator archive allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_archive_customer_v2(gen_random_uuid());raise exception 'Operator client archive allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_restore_customer_v2(gen_random_uuid());raise exception 'Operator restore allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare c uuid; s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); d date:=(now() at time zone 'UTC')::date; x jsonb;
begin
 c:=public.jc_create_customer_v2(gen_random_uuid(),'Archive CI',null);
 perform public.jc_create_manual_v2(s,p,c,'Archive CI',d,d+30);
 perform public.jc_activate_period_v2(p);
 perform public.jc_record_receipt_v2(gen_random_uuid(),p,3000,'wave','CI-ARCHIVE-123',1000,null);
 begin perform public.jc_archive_customer_v2(c);raise exception 'Active client archived';exception when raise_exception then if sqlerrm<>'Archive subscriptions first' then raise;end if;end;
 perform public.jc_archive_subscription_v2(s);
 perform public.jc_archive_subscription_v2(s);
 if (public.jc_list_subscriptions_v2('','all',0,c)->>'count')::int<>0 or (public.jc_list_subscriptions_v2('','archived',0,c)->>'count')::int<>1 then raise exception 'Archive filter failed';end if;
 x:=public.jc_subscription_detail_v2(s,0);
 if x->>'state'<>'archived' or (x->>'count')::int<>1 or (select count(*) from jsonb_array_elements(x->'events') e where e->>'kind'='archived')<>1 then raise exception 'History or idempotency failed';end if;
 if (public.jc_dashboard_v2()->'counts'->>'total')::int<>0 then raise exception 'Archived subscription in operational count';end if;
 perform public.jc_archive_customer_v2(c);
 x:=public.jc_dashboard_v2();
 if (x->'finance'->>'manual_verified')::int<>3000 or (x->'finance'->>'manual_allocated')::int<>1000 then raise exception 'Archive changed finance totals';end if;
 if exists(select 1 from public.jc_find_customers_v2('Archive CI') f where f.id=c) then raise exception 'Archived client visible in lookup';end if;
 begin perform public.jc_create_manual_v2(gen_random_uuid(),gen_random_uuid(),c,'Blocked',d,d+30);raise exception 'Archived client reused';exception when raise_exception then if sqlerrm<>'Archived customer' then raise;end if;end;
 perform public.jc_restore_customer_v2(c);
 if not exists(select 1 from public.jc_find_customers_v2('Archive CI') f where f.id=c) then raise exception 'Restored client not found';end if;
end$$;
rollback;

\ir manager-v2-management.test.sql
\ir manager-v6-tracking.test.sql
