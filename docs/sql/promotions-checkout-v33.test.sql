\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
insert into jc_private.direct_accounts(method,recipient,holder,enabled,actor) values('orange','+99900000001','Recette promotion',true,'00000000-0000-0000-0000-000000000001') on conflict(method) do update set enabled=true;
update public.jc_products set availability='available' where id='netflix';
update jc_private.direct_checkout_control set public_enabled=true where singleton;
set local role anon;
do $$declare r uuid; p uuid; items jsonb:='[{"product_id":"netflix","duration":"1 mois","quantity":1}]';begin
 r:=public.jc_start_direct_payment(repeat('e',64),'orange','CI normal','+99900000003',items,3000);
 p:=public.jc_submit_payment_proof(repeat('e',64),'CI-NORMAL-V33','image/png','iVBORw0KGgo=');
 perform set_config('jc.test.regular_proof',p::text,true);
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare id uuid:=gen_random_uuid(); o uuid;begin
 perform public.jc_save_promotion_v33(gen_random_uuid(),id,0,'CI 20%',true,now()-interval '1 day',now()+interval '1 day','percent',20,'[{"productId":"netflix","duration":"1 mois"}]');
 perform set_config('jc.test.promotion_id',id::text,true);
 o:=public.jc_accept_direct_payment(current_setting('jc.test.regular_proof')::uuid,'CI-NORMAL-V33');
 if (select total from public.jc_orders where jc_orders.id=o)<>3000 then raise exception 'Historical normal request repriced';end if;
end$$;
reset role;
set local role anon;
do $$declare r uuid;p uuid;items jsonb:='[{"product_id":"netflix","duration":"1 mois","quantity":1,"unit_price":1}]';begin
 begin perform public.jc_start_direct_payment(repeat('f',64),'orange','CI promo','+99900000004',items,1);raise exception 'Underpayment accepted';exception when raise_exception then if sqlerrm<>'Price changed' then raise;end if;end;
 begin perform public.jc_start_direct_payment(repeat('f',64),'orange','CI promo','+99900000004',items,3000);raise exception 'Stale price accepted';exception when raise_exception then if sqlerrm<>'Price changed' then raise;end if;end;
 r:=public.jc_start_direct_payment(repeat('f',64),'orange','CI promo','+99900000004',items,2400);
 if public.jc_payment_link_status(repeat('f',64))->>'amount'<>'2400' then raise exception 'Promo total mismatch';end if;
 p:=public.jc_submit_payment_proof(repeat('f',64),'CI-PROMO-V33','image/png','iVBORw0KGgo=');
 perform set_config('jc.test.promotion_proof',p::text,true);
 perform set_config('jc.test.promotion_request',r::text,true);
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare id uuid:=current_setting('jc.test.promotion_id')::uuid;o uuid; p uuid:=current_setting('jc.test.promotion_proof')::uuid;begin
 perform public.jc_save_promotion_v33(gen_random_uuid(),id,1,'CI 20%',false,now()-interval '1 day',now()+interval '1 day','percent',20,'[{"productId":"netflix","duration":"1 mois"}]');
 if public.jc_public_promotions_v33()<>'[]'::jsonb then raise exception 'Disable failed';end if;
 o:=public.jc_accept_direct_payment(p,'CI-PROMO-V33');
 if public.jc_accept_direct_payment(p,'CI-PROMO-V33')<>o or (select total from public.jc_orders where jc_orders.id=o)<>2400 or (select count(*) from public.jc_payments where order_id=o and amount=2400)<>1 or (select unit_price from public.jc_order_items where order_id=o)<>2400 then raise exception 'Snapshot not preserved';end if;
 if (public.jc_promotion_stats_v33(id)->>'orders')::int<>1 or (public.jc_promotion_stats_v33(id)->>'revenue')::int<>2400 or (public.jc_promotion_stats_v33(id)->>'savings')::int<>600 or public.jc_promotion_stats_v33(id)->'grossMargin'<>'null'::jsonb then raise exception 'Promotion statistics mismatch';end if;
end$$;
reset role;
set local role anon;
do $$begin
 begin perform public.jc_promotion_stats_v33(current_setting('jc.test.promotion_id')::uuid);raise exception 'Anonymous stats allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
do $$declare x jsonb;begin
 select items->0 into x from jc_private.direct_requests where id=current_setting('jc.test.promotion_request')::uuid;
 if x->>'regular_unit_price'<>'3000' or x->>'unit_price'<>'2400' or x->>'promotion_id'<>current_setting('jc.test.promotion_id') then raise exception 'Missing trusted promotion snapshot';end if;
 if has_function_privilege('authenticated','jc_private.create_promoted_direct_order_v33(uuid,uuid)','EXECUTE') then raise exception 'Internal creator exposed';end if;
 if (select unit_price from public.jc_prices where product_id='netflix' and duration='1 mois')<>3000 then raise exception 'Regular price overwritten';end if;
end$$;
rollback;
