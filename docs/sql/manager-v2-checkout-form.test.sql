\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
insert into jc_private.direct_accounts(method,recipient,holder,enabled,actor) values('orange','+99900000001','Recette',true,'00000000-0000-0000-0000-000000000001') on conflict(method) do update set enabled=true;
update public.jc_products set availability='available' where id='netflix';
update jc_private.direct_checkout_control set public_enabled=true where singleton;
set local role anon;
do $test$ declare t text;r uuid;items jsonb:='[{"product_id":"netflix","duration":"1 mois","quantity":1}]';begin
 for i in 1..10 loop
  t:=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
  r:=public.jc_start_direct_payment(t,'orange','Recette','+99900000002',items,3000);
  if public.jc_start_direct_payment(t,'orange','Recette','+99900000002',items,3000)<>r then raise exception 'Idempotency failed';end if;
 end loop;
 begin perform public.jc_start_direct_payment(encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),'orange','Recette','+99900000002',items,3000);raise exception 'Limit failed';exception when raise_exception then if sqlerrm<>'Phone request limit' then raise;end if;end;
 if has_function_privilege('anon','public.jc_create_complete_offer_v3(uuid,text,text,jsonb,text,text,text,boolean,boolean)','EXECUTE') then raise exception 'Anonymous offer creation';end if;
end $test$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $test$ declare req uuid:=gen_random_uuid();v_id text;begin
 v_id:=public.jc_create_complete_offer_v3(req,'Fiche complète CI','other','[{"months":1,"price":1500}]','Description complète de recette','image/png','iVBORw0KGgo=',false,false);
 if exists(select 1 from jsonb_array_elements(public.jc_public_manager_offers_v2()) x where x->>'id'=v_id) then raise exception 'Draft leaked';end if;
 perform public.jc_create_complete_offer_v3(req,'Fiche complète CI','other','[{"months":1,"price":1500}]','Description complète de recette','image/png','iVBORw0KGgo=',true,true);
 if not exists(select 1 from jsonb_array_elements(public.jc_public_manager_offers_v2()) x where x->>'id'=v_id and x->>'description'='Description complète de recette') then raise exception 'Complete publication failed';end if;
end $test$;
rollback;
