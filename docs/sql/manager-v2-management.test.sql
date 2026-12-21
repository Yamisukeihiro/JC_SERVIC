\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role anon;
do $$begin
  begin perform public.jc_set_suspended_v2(gen_random_uuid(),true);raise exception 'Anonymous access'; exception when insufficient_privilege then null;end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
  begin perform public.jc_create_subscription_v2(null,null,null,null,null,null,null,null,null,null,null);raise exception 'Operator create';exception when insufficient_privilege then null;end;
  begin perform public.jc_edit_account_v2(null,null,null,null,null);raise exception 'Operator edit';exception when insufficient_privilege then null;end;
  begin perform public.jc_set_suspended_v2(null,true);raise exception 'Operator suspend';exception when insufficient_privilege then null;end;
  begin perform public.jc_correct_period_v2(null,null,null,null,null,null);raise exception 'Operator dates';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare
  c uuid; s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
  d date:=(now() at time zone 'UTC')::date; x jsonb; price integer;
begin
  c:=public.jc_create_customer_v2(gen_random_uuid(),'CI gestion',null);
  begin
    perform public.jc_create_subscription_v2(s,p,c,'Test',d,d+15,null,null,null,'invalid','');
    raise exception 'Invalid account accepted';
  exception when invalid_parameter_value then null; end;
  perform public.jc_create_subscription_v2(s,p,c,'Test',d,d+15,null,null,null,'a@example.invalid','Note privée');
  perform public.jc_create_subscription_v2(s,p,c,'Test',d,d+15,null,null,null,'a@example.invalid','Note privée');
  x:=public.jc_subscription_detail_v2(s,0);
  if x->>'assigned_email'<>'a@example.invalid' or x->>'note'<>'Note privée' or (x->>'count')::int<>1 then raise exception 'Initial account'; end if;
  if public.jc_list_subscriptions_v2('','all',0,c)::text like '%example.invalid%' then raise exception 'Account in list';end if;
  perform public.jc_edit_account_v2(s,'','','a@example.invalid','Note privée');
  begin perform public.jc_edit_account_v2(s,'x@example.invalid','','a@example.invalid','Note privée');
    raise exception 'Stale edit';exception when serialization_failure then null;end;
  perform public.jc_activate_period_v2(p);
  perform public.jc_correct_period_v2(s,p,d,d+15,d-1,d+3);
  if (public.jc_list_subscriptions_v2('','due_soon',0,c)->>'count')::int<>1 then raise exception 'Due date not refreshed';end if;
  perform public.jc_set_suspended_v2(s,true);
  perform public.jc_set_suspended_v2(s,true);
  if (public.jc_list_subscriptions_v2('','suspended',0,c)->>'count')::int<>1 or
    (public.jc_list_subscriptions_v2('','due_soon',0,c)->>'count')::int<>0 then raise exception 'Suspension';end if;
  perform public.jc_set_suspended_v2(s,false);
  perform public.jc_renew_manual_v2(s,p,r,d+3,d+33);
  begin perform public.jc_correct_period_v2(s,p,d-1,d+3,d-1,d+4);
    raise exception 'Overlap';exception when exclusion_violation then null;end;
  begin perform public.jc_correct_period_v2(s,p,d,d+15,d-1,d+2);
    raise exception 'Stale dates';exception when serialization_failure then null;end;
  x:=public.jc_subscription_detail_v2(s,0);
  if x->>'assigned_email'<>'' or x->>'note'<>'' or x->>'state'<>'open' or
    (select count(*) from jsonb_array_elements(x->'events') e where e->>'kind'='suspended')<>1 then raise exception 'Resume or clearing';end if;
  perform public.jc_archive_subscription_v2(s);
  begin perform public.jc_set_suspended_v2(s,false);raise exception 'Archived write';
    exception when raise_exception then if sqlerrm<>'Subscription is read only' then raise;end if;end;
  select unit_price into strict price from public.jc_prices where product_id='netflix' and duration='1 mois';
  s:=gen_random_uuid();
  perform public.jc_create_subscription_v2(s,gen_random_uuid(),c,null,d,(d+interval '1 month')::date,'netflix','1 mois',price,'b@example.invalid','Profil B');
  x:=public.jc_subscription_detail_v2(s,0);
  if x->>'assigned_email'<>'b@example.invalid' or x->>'note'<>'Profil B' then raise exception 'Catalogue details';end if;
end$$;
reset role;
rollback;
