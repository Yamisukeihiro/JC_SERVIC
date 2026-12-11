\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
insert into jc_private.direct_accounts(method,recipient,holder,enabled,actor) values('orange','+99900000001','CI',true,'00000000-0000-0000-0000-000000000001') on conflict(method) do nothing;
insert into jc_private.direct_requests(token_hash,method,recipient,holder,amount,customer_name,customer_phone,items) values(decode(repeat('a',64),'hex'),'orange','+99900000001','CI',3000,'CI','+99900000002','[{"product_id":"spotify","duration":"1 mois","quantity":1,"unit_price":3000,"product_name":"CI"}]');
-- A customer may submit proof for seven days after the quote expires.
insert into jc_private.direct_requests(token_hash,method,recipient,holder,amount,customer_name,customer_phone,items,created_at,expires_at) values(decode(repeat('b',64),'hex'),'orange','+99900000001','CI',3000,'CI','+99900000003','[{"product_id":"canva","duration":"1 mois","quantity":1,"unit_price":3000,"product_name":"CI"}]',now()-interval '2 days',now()-interval '1 day');
set role anon;
do $$begin
 if jsonb_array_length(public.jc_historical_catalogue_v3())<>26 then raise exception 'Historical coverage';end if;
 begin perform public.jc_save_historical_offer_v3(gen_random_uuid(),'netflix','{}',4000,'Description CI','image/png','iVBORw0KGgo=',true);raise exception 'Anonymous update allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 begin perform public.jc_save_historical_offer_v3(gen_random_uuid(),'netflix','{}',4000,'Description CI','image/png','iVBORw0KGgo=',true);raise exception 'Operator update allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare old jsonb; changed jsonb; pending jsonb; req uuid:=gen_random_uuid();begin
 select x into strict pending from jsonb_array_elements(public.jc_historical_catalogue_v3()) x where x->>'id'='spotify';
 begin perform public.jc_save_historical_offer_v3(gen_random_uuid(),'spotify',pending,(pending->>'basePrice')::int+100,'Description CI modifiée',null,null,true);raise exception 'Pending payment not protected';exception when raise_exception then if sqlerrm<>'Pending direct payment' then raise;end if;end;
 select x into strict pending from jsonb_array_elements(public.jc_historical_catalogue_v3()) x where x->>'id'='canva';
 begin perform public.jc_save_historical_offer_v3(gen_random_uuid(),'canva',pending,(pending->>'basePrice')::int+100,'Description CI modifiée',null,null,true);raise exception 'Expired request proof window not protected';exception when raise_exception then if sqlerrm<>'Pending direct payment' then raise;end if;end;
 select x into strict pending from jsonb_array_elements(public.jc_historical_catalogue_v3()) x where x->>'id'='spotify';
 changed:=public.jc_save_historical_offer_v3(gen_random_uuid(),'spotify',pending,(pending->>'basePrice')::int,'Description CI sans logo',null,null,true);
 if changed->>'description'<>'Description CI sans logo' or changed->>'logo' is not null then raise exception 'Optional logo failed';end if;
 select x into strict old from jsonb_array_elements(public.jc_historical_catalogue_v3()) x where x->>'id'='netflix';
 changed:=public.jc_save_historical_offer_v3(req,'netflix',old,3500,'Description CI actualisée','image/png','iVBORw0KGgo=',true);
 if (changed->>'basePrice')::int<>3500 or changed->>'description'<>'Description CI actualisée' or changed->>'logo'<>'iVBORw0KGgo=' then raise exception 'Publication failed';end if;
 if (select unit_price from public.jc_prices where product_id='netflix' and duration='3 mois (-5%)')<>9975 then raise exception 'Price group mismatch';end if;
 if public.jc_save_historical_offer_v3(req,'netflix',old,3500,'Description CI actualisée','image/png','iVBORw0KGgo=',true)<>changed then raise exception 'Retry mismatch';end if;
 begin perform public.jc_save_historical_offer_v3(gen_random_uuid(),'netflix',old,3600,'Description CI actualisée','image/png','iVBORw0KGgo=',true);raise exception 'Stale update accepted';exception when serialization_failure then null;end;
end$$;
reset role;
rollback;
