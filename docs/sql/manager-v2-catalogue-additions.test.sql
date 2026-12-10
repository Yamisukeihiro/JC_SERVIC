\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role anon;
do $$begin
 begin perform public.jc_create_manager_offer_v2(gen_random_uuid(),'CI','other','[{"months":1,"price":1000}]');raise exception 'Anonymous create allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 begin perform public.jc_create_manager_offer_v2(gen_random_uuid(),'CI','other','[{"months":1,"price":1000}]');raise exception 'Operator create allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare req uuid:=gen_random_uuid(); v_id text; c uuid; s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); d date:=current_date; x jsonb; forms jsonb:='[{"months":1,"price":1500},{"months":3,"price":4000}]';
begin
 v_id:=public.jc_create_manager_offer_v2(req,'CI nouvelle offre','other',forms);
 if v_id<>'manager-'||req::text then raise exception 'ID mismatch';end if;
 if public.jc_create_manager_offer_v2(req,'CI nouvelle offre','other',forms)<>v_id then raise exception 'Retry failed';end if;
 if (select count(*) from public.jc_prices where product_id=v_id)<>2 then raise exception 'Formula mismatch';end if;
 if (select availability from public.jc_products where jc_products.id=v_id)<>'unknown' then raise exception 'Internal offer public';end if;
 if jsonb_array_length(public.jc_public_manager_offers_v2())<>0 then raise exception 'Draft public';end if;
 begin perform public.jc_save_manager_offer_content_v2(v_id,'Description de test','image/png','iVBORw0KGgo=',true,false);raise exception 'Missing confirmation accepted';exception when raise_exception then if sqlerrm<>'Explicit confirmation required' then raise;end if;end;
 perform public.jc_save_manager_offer_content_v2(v_id,'Description de test','image/png','iVBORw0KGgo=',true,true);
 x:=public.jc_public_manager_offers_v2();
 if jsonb_array_length(x)<>1 or x->0->>'id'<>v_id or (x->0->'formulas'->1->>'price')::int<>4000 or x->0->>'logo'<>'iVBORw0KGgo=' then raise exception 'Publication mismatch';end if;
 perform public.jc_save_manager_offer_content_v2(v_id,'Description de test','image/png','iVBORw0KGgo=',false,false);
 if jsonb_array_length(public.jc_public_manager_offers_v2())<>0 then raise exception 'Withdrawn offer public';end if;
 x:=public.jc_catalogue_candidate_preview();
 if jsonb_array_length(x->'products')<>26 or jsonb_array_length(x->'prices')<>66 then raise exception 'Store coverage changed';end if;
 c:=public.jc_create_customer_v2(gen_random_uuid(),'Catalogue CI',null);
 perform public.jc_save_catalogue_period_v2(s,p,c,v_id,'1 mois',1500,d,(d+interval '1 month')::date,null);
 if (public.jc_subscription_detail_v2(s,0)->'periods'->0->>'catalogue_price')::int<>1500 then raise exception 'Subscription price mismatch';end if;
end$$;
reset role;
do $$declare v_id text;begin
 select p.id into strict v_id from public.jc_products p where p.id like 'manager-%';
 begin update public.jc_products set availability='available' where jc_products.id=v_id;raise exception 'Publication guard failed';exception when raise_exception then if sqlerrm<>'Internal offer requires Store publication workflow' then raise;end if;end;
 begin perform jc_private.direct_quote(jsonb_build_array(jsonb_build_object('product_id',v_id,'duration','1 mois','quantity',1)));raise exception 'Internal direct quote allowed';exception when raise_exception then if sqlerrm<>'Unavailable offer' then raise;end if;end;
end$$;
rollback;
