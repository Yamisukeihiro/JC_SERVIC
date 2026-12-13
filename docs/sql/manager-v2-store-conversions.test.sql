begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
insert into jc_private.direct_accounts(method,recipient,holder,enabled,actor)
values('orange','+99900000001','Recette',true,'00000000-0000-0000-0000-000000000001') on conflict(method) do update set enabled=true;
update public.jc_products set availability='available' where id in ('netflix','airpods-pro-2-standard');
update jc_private.direct_checkout_control set public_enabled=true where singleton;
set local role anon;
do $$begin
 begin perform public.jc_store_conversions(7);raise exception 'Anonymous';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 begin perform public.jc_store_conversions(7);raise exception 'Operator';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
 assert public.jc_store_conversions(7) @> '{"requests":0,"proofs":0,"paid":0,"subscriptions":0,"activated":0}';
 begin perform public.jc_store_conversions(30);raise exception 'Incomplete history';exception when raise_exception then if sqlerrm<>'Invalid window' then raise;end if;end;
end$$;
reset role;
set local role anon;
do $$
declare t text; r uuid; items jsonb:='[{"product_id":"netflix","duration":"1 mois","quantity":2},{"product_id":"airpods-pro-2-standard","duration":"1 article","quantity":1}]';
begin
 for i in 1..4 loop
   t:=repeat(i::text,64);
   r:=public.jc_start_direct_payment(t,'orange','Recette','+99900000002',items,11000);
   assert r=public.jc_start_direct_payment(t,'orange','Recette','+99900000002',items,11000);
   if i<3 then perform set_config('jc.test.proof'||i,public.jc_submit_payment_proof(t,'TEST-CONV-'||i,'image/png','iVBORw0KGgo=')::text,true);end if;
   perform set_config('jc.test.req'||i,r::text,true);
 end loop;
end$$;
reset role;
update jc_private.direct_requests set created_at=now()-interval '6 days' where id=current_setting('jc.test.req3')::uuid;
update jc_private.direct_requests set created_at=now()-interval '7 days' where id=current_setting('jc.test.req4')::uuid;
set local role authenticated;
do $$
declare o uuid; i uuid; s uuid; x jsonb; p uuid; e uuid; r uuid; d date:=(now() at time zone 'UTC')::date;
begin
 assert public.jc_store_conversions(1) @> '{"requests":2,"proofs":2,"paid":0}';
 assert public.jc_store_conversions(7) @> '{"requests":3,"proofs":2,"paid":0}';
 o:=public.jc_accept_direct_payment(current_setting('jc.test.proof1')::uuid,'TEST-CONV-1');
 assert public.jc_store_conversions(7) @> '{"requests":3,"proofs":2,"paid":1,"subscriptions":2,"activated":0}';
 perform public.jc_set_order_status(o,'fulfilled');
 select id into strict i from public.jc_order_items where order_id=o and months>0;
 perform public.jc_activate_subscription(i,1,d);
 perform public.jc_activate_subscription(i,2,d+1);
 assert public.jc_store_conversions(7) @> '{"subscriptions":2,"activated":1}';
 select value into strict x from jsonb_array_elements(public.jc_preview_import_v2('store_subscription',0)->'rows') where value->>'starts_on'=d::text;
 s:=public.jc_import_subscription_v2('store_subscription',(x->>'id')::uuid,x->>'source_hash',null,false);
 assert public.jc_store_conversions(7) @> '{"subscriptions":2,"activated":1}';
 p:=(public.jc_subscription_detail_v2(s,0)->'periods'->0->>'id')::uuid;
 select id into strict r from public.jc_payments where order_id=o;
 e:=public.jc_record_receipt_v2(gen_random_uuid(),p,null,null,null,3000,r);
 perform public.jc_record_refund_v2(gen_random_uuid(),e,1000,'TEST-CONV-RF','CI refund');
 assert public.jc_store_conversions(7) @> '{"requests":3,"proofs":2,"paid":0,"subscriptions":0,"activated":0}';
end$$;
rollback;
