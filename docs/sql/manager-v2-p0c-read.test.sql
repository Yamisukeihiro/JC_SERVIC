\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role anon;
do $$begin
 begin perform public.jc_list_subscriptions_v2('','all',0);raise exception 'Anonymous listing allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_subscription_detail_v2(gen_random_uuid(),0);raise exception 'Anonymous detail allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_find_customers_v2('');raise exception 'Anonymous search allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 begin perform public.jc_list_subscriptions_v2('','all',0);raise exception 'Operator listing allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_subscription_detail_v2(gen_random_uuid(),0);raise exception 'Operator detail allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_find_customers_v2('');raise exception 'Operator search allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare c uuid; s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); d date:=(now() at time zone 'UTC')::date; x jsonb;
begin
 c:=public.jc_create_customer('Client CI V2','+22670000000');
 perform public.jc_create_manual_v2(s,p,c,'Netflix CI',d-20,d+3);
 x:=public.jc_list_subscriptions_v2('netflix','pending_activation',0);
 if (x->>'count')::int<>1 or x->'rows'->0->>'status'<>'pending_activation' then raise exception 'Pending filter';end if;
 perform public.jc_activate_period_v2(p);
 x:=public.jc_list_subscriptions_v2('70000000','active',0);
 if (x->>'count')::int<>1 or x->'rows'->0->>'status'<>'due_soon' then raise exception 'Active includes due soon';end if;
 perform public.jc_renew_manual_v2(s,p,r,d+3,d+33);
 x:=public.jc_list_subscriptions_v2('Client CI','due_soon',0);
 if x->'rows'->0->>'period_id'<>p::text or x->'rows'->0->>'latest_period_id'<>r::text then raise exception 'Current and renewal period mismatch';end if;
 if (public.jc_list_subscriptions_v2('other','all',0)->>'count')::int<>0 then raise exception 'Search mismatch';end if;
 if jsonb_array_length(public.jc_list_subscriptions_v2('','all',30)->'rows')<>0 then raise exception 'Pagination mismatch';end if;
 if (public.jc_list_subscriptions_v2('','all',0,c)->>'count')::int<>1 then raise exception 'Exact customer filter missing';end if;
 if (public.jc_list_subscriptions_v2('','all',0,gen_random_uuid())->>'count')::int<>0 then raise exception 'Exact customer filter leaking';end if;
 x:=public.jc_subscription_detail_v2(s,0);
 if (x->>'count')::integer<>2 or jsonb_array_length(x->'periods')<>2 or jsonb_array_length(x->'events')<>3 then raise exception 'Detail history mismatch';end if;
 if x->'customer'->>'id'<>c::text or x->'periods'->0->>'previous_period_id'<>p::text then raise exception 'Detail relation mismatch';end if;
 if jsonb_array_length(public.jc_subscription_detail_v2(s,20)->'periods')<>0 then raise exception 'Detail pagination mismatch';end if;

end$$;

do $catalogue_test$declare c uuid; s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); d date:=(now() at time zone 'UTC')::date; e date; x jsonb; price integer; renewal_price integer;
begin
 c:=public.jc_create_customer_v2(gen_random_uuid(),'Catalogue CI %_',null);
 if (select count(*) from public.jc_find_customers_v2('catalogue ci %_') f where f.id=c and f.phone='')<>1 then raise exception 'Literal search or blank phone failed';end if;
 if (select count(*) from public.jc_find_customers_v2('catalogue ci %_ absent'))<>0 then raise exception 'Empty search result mismatch';end if;
 if (select count(*) from public.jc_find_customers_v2('70000000'))<>1 then raise exception 'Phone search failed';end if;
 select unit_price into strict price from public.jc_prices where product_id='netflix' and duration='1 mois';
 e:=(d+interval '1 month')::date;
 begin perform public.jc_save_catalogue_period_v2(s,p,c,'netflix','1 mois',price+1,d,e,null);raise exception 'Stale price accepted';exception when raise_exception then if sqlerrm<>'Catalogue price changed' then raise;end if;end;
 begin perform public.jc_save_catalogue_period_v2(s,p,c,'netflix','1 mois',price,d,e+1,null);raise exception 'Incorrect end accepted';exception when raise_exception then if sqlerrm<>'Catalogue duration mismatch' then raise;end if;end;
 if public.jc_save_catalogue_period_v2(s,p,c,'netflix','1 mois',price,d,e,null)<>s then raise exception 'Catalogue create failed';end if;
 if public.jc_save_catalogue_period_v2(s,p,c,'netflix','1 mois',price,d,e,null)<>s then raise exception 'Catalogue retry failed';end if;
 perform public.jc_activate_period_v2(p);
 begin perform public.jc_renew_manual_v2(s,p,r,e,(e+interval '1 month')::date);raise exception 'Unlinked renewal accepted';exception when raise_exception then if sqlerrm<>'Catalogue plan required' then raise;end if;end;
 select unit_price into strict renewal_price from public.jc_prices where product_id='netflix' and duration='3 mois (-5%)';
 perform public.jc_save_catalogue_period_v2(s,r,c,'netflix','3 mois (-5%)',renewal_price,e,(e+interval '3 months')::date,p);
 x:=public.jc_list_subscriptions_v2('','all',0,c);
 if x->'rows'->0->>'product_id'<>'netflix' or (x->'rows'->0->>'catalogue_price')::int<>price then raise exception 'Catalogue link missing';end if;
 if x->'rows'->0->>'displayed_formula_label'<>'1 mois' or (x->'rows'->0->>'latest_catalogue_price')::int<>renewal_price or x->'rows'->0->>'formula_label'<>'3 mois (-5%)' then raise exception 'Current and future catalogue periods confused';end if;
 x:=public.jc_subscription_detail_v2(s,0);
 if (x->>'count')::int<>2 or x->'periods'->0->>'agreed_price_xof' is not null then raise exception 'Inferred price or missing renewal';end if;
 if (x->'periods'->0->>'catalogue_price')::int<>renewal_price or (x->'periods'->1->>'catalogue_price')::int<>price then raise exception 'Historical plan price mismatch';end if;
end$catalogue_test$;
rollback;
