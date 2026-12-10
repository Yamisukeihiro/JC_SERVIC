\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role anon;
do $$begin
 begin perform public.jc_preview_import_v2('manual_register',0);raise exception 'Anonymous preview allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 begin perform public.jc_preview_import_v2('store_subscription',0);raise exception 'Operator preview allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_import_subscription_v2('store_subscription',gen_random_uuid(),repeat('a',64),null,true);raise exception 'Operator import allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare c uuid; o uuid; i uuid; d date:=(now() at time zone 'UTC')::date;
begin
 c:=public.jc_create_customer('Client migration CI','+22670000000');
 o:=public.jc_create_order(c,'[{"product_id":"netflix","duration":"1 mois","quantity":2}]');
 perform public.jc_set_order_status(o,'confirmed');
 perform public.jc_record_payment(o,6000,'wave','MIGRATION-CI');
 perform public.jc_set_order_status(o,'fulfilled');
 select id into i from public.jc_order_items where order_id=o;
 perform public.jc_activate_subscription(i,1,d);
 perform public.jc_activate_subscription(i,2,d);
 perform set_config('jc.test.migration_customer',c::text,true);
end$$;
reset role;
insert into jc_private.subscription_register(id,last_name,first_name,phone,assigned_email,service,starts_on,months,note,archived,created_by)
values('00000000-0000-4000-8000-000000000099','Client migration','CI','','migration-ci@example.invalid','Spotify CI',(now() at time zone 'UTC')::date,1,'Note historique CI',false,'00000000-0000-0000-0000-000000000001');
set role authenticated;
do $$declare c uuid:=current_setting('jc.test.migration_customer')::uuid; row_data jsonb; result jsonb; s uuid; h text; id uuid;
begin
 result:=public.jc_preview_import_v2('store_subscription',0);
 if (result->>'count')::int<>2 then raise exception 'Store preview count';end if;
 for row_data in select value from jsonb_array_elements(result->'rows') loop
  id:=(row_data->>'id')::uuid;h:=row_data->>'source_hash';
  s:=public.jc_import_subscription_v2('store_subscription',id,h,null,false);
  if public.jc_import_subscription_v2('store_subscription',id,h,null,false)<>s then raise exception 'Store import not idempotent';end if;
 end loop;
 result:=public.jc_preview_import_v2('manual_register',0);
 row_data:=result->'rows'->0;id:=(row_data->>'id')::uuid;h:=row_data->>'source_hash';
 if row_data->>'status'<>'match_customer' then raise exception 'Manual requires reconciliation';end if;
 begin perform public.jc_import_subscription_v2('manual_register',id,h,null,false);raise exception 'Unmatched accepted';exception when raise_exception then if sqlerrm<>'Customer must be verified' then raise;end if;end;
 begin perform public.jc_import_subscription_v2('manual_register',id,repeat('a',64),c,false);raise exception 'Stale hash accepted';exception when serialization_failure then null;end;
 s:=public.jc_import_subscription_v2('manual_register',id,h,c,false);
 if public.jc_import_subscription_v2('manual_register',id,h,c,false)<>s then raise exception 'Manual import not idempotent';end if;
 if public.jc_preview_import_v2('manual_register',0)->'rows'->0->>'status'<>'imported' then raise exception 'Preview missing ledger';end if;
end$$;
reset role;
do $$begin
 if not exists(select 1 from jc_private.subscriptions_v2 where source='migration' and assigned_email='migration-ci@example.invalid' and note='Note historique CI') then raise exception 'Historical metadata lost';end if;
 if (select count(*) from jc_private.subscription_import_ledger_v2)<>3 or (select count(*) from jc_private.subscription_periods_v2)<>3 then raise exception 'Duplicate imports';end if;
 if (select count(*) from jc_private.subscription_periods_v2 where activation_state='activated')<>2 then raise exception 'Manual activation invented';end if;
 if (select count(*) from public.jc_payments)<>1 or (select count(*) from public.jc_subscriptions)<>2 or (select count(*) from jc_private.subscription_register)<>1 then raise exception 'Source or finance mutated';end if;
end$$;
rollback;
