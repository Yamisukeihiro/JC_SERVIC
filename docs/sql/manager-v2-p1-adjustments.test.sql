\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $operator$begin
 begin perform public.jc_reverse_allocation_v2(null,'CI test');raise exception 'Operator reversal allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_record_refund_v2(null,null,1,'CI test','CI test');raise exception 'Operator refund allowed';exception when insufficient_privilege then null;end;
end $operator$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $adjustments$
declare c uuid; o uuid; item uuid; d date:=(now() at time zone 'UTC')::date; st jsonb; row_data jsonb; sid uuid; period uuid; event uuid; receipt uuid; allocation uuid; refund uuid:=gen_random_uuid(); x jsonb; s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); manual uuid:=gen_random_uuid();
begin
 c:=public.jc_create_customer('Adjustments CI','+22670000000');
 o:=public.jc_create_order(c,'[{"product_id":"netflix","duration":"1 mois","quantity":2}]');
 perform public.jc_set_order_status(o,'confirmed');
 perform public.jc_record_payment(o,6000,'wave','CI-STORE-ADJUST');
 perform public.jc_set_order_status(o,'fulfilled');
 select id into strict item from public.jc_order_items where order_id=o;
 select id into strict receipt from public.jc_payments where order_id=o;
 perform public.jc_activate_subscription(item,1,d);
 perform public.jc_activate_subscription(item,2,d);
 st:=public.jc_preview_import_v2('store_subscription',0);
 row_data:=st->'rows'->0;
 sid:=public.jc_import_subscription_v2('store_subscription',(row_data->>'id')::uuid,row_data->>'source_hash',null,false);
 x:=public.jc_subscription_detail_v2(sid,0);
 period:=(x->'periods'->0->>'id')::uuid;
 event:=public.jc_record_receipt_v2(gen_random_uuid(),period,null,null,null,3000,receipt);
 x:=public.jc_period_finance_v2(period);
 allocation:=(x->'receipts'->0->>'allocation_id')::uuid;
 begin perform public.jc_record_refund_v2(refund,event,3001,'CI-REFUND','CI refund');raise exception 'Excess refund accepted';exception when raise_exception then if sqlerrm<>'Reverse allocation before recording refund' then raise;end if;end;
 perform public.jc_reverse_allocation_v2(allocation,'CI wrong allocation');
 perform public.jc_reverse_allocation_v2(allocation,'CI wrong allocation');
 perform public.jc_record_refund_v2(refund,event,1000,'CI-REFUND','CI refund');
 perform public.jc_record_refund_v2(refund,event,1000,'CI-REFUND','CI refund');
 row_data:=st->'rows'->1;
 sid:=public.jc_import_subscription_v2('store_subscription',(row_data->>'id')::uuid,row_data->>'source_hash',null,false);
 x:=public.jc_subscription_detail_v2(sid,0);period:=(x->'periods'->0->>'id')::uuid;
 begin perform public.jc_record_receipt_v2(gen_random_uuid(),period,null,null,null,5001,receipt);raise exception 'Refund not deducted';exception when raise_exception then if sqlerrm<>'Allocation exceeds verified amount' then raise;end if;end;
 perform public.jc_record_receipt_v2(gen_random_uuid(),period,null,null,null,5000,receipt);
 perform public.jc_create_manual_v2(s,p,c,'Service CI',d,d+30);
 begin perform public.jc_record_receipt_v2(manual,p,3000,'wave','ci-store-adjust',1000,null);raise exception 'Store duplicate accepted';exception when raise_exception then if sqlerrm<>'Reference already in Store' then raise;end if;end;
 perform public.jc_record_receipt_v2(manual,p,3000,'wave','CI-MANUAL-ADJUST',1000,null);
 perform public.jc_record_refund_v2(gen_random_uuid(),manual,1000,'CI-MANUAL-REFUND','CI refund');
 begin perform public.jc_correct_receipt_v2(manual,'CI wrong receipt');raise exception 'Refunded receipt void accepted';exception when raise_exception then if sqlerrm<>'Refunded receipt cannot be voided' then raise;end if;end;
 x:=public.jc_dashboard_v2();
 if (x->'finance'->>'store_verified')::int<>6000 or (x->'finance'->>'store_allocated')::int<>5000 or (x->'finance'->>'store_refunded')::int<>1000 or (x->'finance'->>'manual_refunded')::int<>1000 then raise exception 'Adjustment totals mismatch';end if;
end $adjustments$;
reset role;
do $integrity$begin
 if (select count(*) from public.jc_payments)<>1 or (select sum(amount) from public.jc_payments)<>6000 or (select count(*) from jc_private.allocation_reversals_v2)<>1 or (select count(*) from jc_private.payment_refunds_v2)<>2 then raise exception 'Historical receipt mutated or refund duplicated';end if;
end $integrity$;
rollback;
