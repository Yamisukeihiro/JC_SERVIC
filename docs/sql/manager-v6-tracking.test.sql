\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values
 ('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role anon;
do $$ begin
  begin perform public.jc_subscription_tracking_v2('accounts',0); raise exception 'Anonymous read';
    exception when insufficient_privilege then null;end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$ begin
  begin perform public.jc_subscription_tracking_v2('accounts',0); raise exception 'Operator read';
    exception when insufficient_privilege then null;end;
  begin perform public.jc_set_contact_day_v2(null,null,null,true); raise exception 'Operator contact';
    exception when insufficient_privilege then null;end;
  begin perform public.jc_set_account_capacity_v2(null,null,null,3); raise exception 'Operator capacity';
    exception when insufficient_privilege then null;end;
  begin perform public.jc_change_offer_v2(null,null,null,null,null,null,null,null,null,null); raise exception 'Operator change';
    exception when insufficient_privilege then null;end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$
declare
  c uuid; s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
  b uuid:=gen_random_uuid(); bp uuid:=gen_random_uuid(); new_id uuid:=gen_random_uuid(); np uuid:=gen_random_uuid();
  d date:=(now() at time zone 'UTC')::date; x jsonb; k text; price integer;
begin
  c:=public.jc_create_customer_v2(gen_random_uuid(),'Test V6',null);
  perform public.jc_create_subscription_v2(s,p,c,'Netflix — 1 mois',d-12,d+3,null,null,null,'Seat@example.invalid','Profil B');
  perform public.jc_activate_period_v2(p);
  perform public.jc_create_subscription_v2(b,bp,c,'Spotify — 1 mois',d-12,d+2,null,null,null,'seat@example.invalid','');
  perform public.jc_activate_period_v2(bp);
  select value->>'account_key' into strict k from jsonb_array_elements(public.jc_subscription_tracking_v2('accounts',0)->'rows')
    where value->>'id'=s::text;
  if k is distinct from 'seat@example.invalid::netflix' then raise exception 'Service key';end if;
  perform public.jc_set_account_capacity_v2(s,k,null,4);
  perform public.jc_set_account_capacity_v2(s,k,null,4);
  begin perform public.jc_set_account_capacity_v2(s,k,null,3);raise exception 'Stale override';
    exception when serialization_failure then null;end;
  begin perform public.jc_set_account_capacity_v2(b,k,4,5);raise exception 'Foreign account';
    exception when serialization_failure then null;end;
  begin perform public.jc_set_account_capacity_v2(s,k,4,51);raise exception 'Bad limit';
    exception when invalid_parameter_value then null;end;
  x:=public.jc_subscription_tracking_v2('accounts',0);
  if (select count(*) from jsonb_array_elements(x->'rows') where value->>'capacity'='4')<>1 then
    raise exception 'Shared seat count';end if;
  perform public.jc_set_contact_day_v2(s,p,d,true);
  perform public.jc_set_contact_day_v2(s,p,d,true);
  x:=public.jc_subscription_tracking_v2('followups',0);
  if (select count(*) from jsonb_array_elements(x->'rows') where value->>'handled_today'='true')<>1 then
    raise exception 'Contact persistence';end if;
  if x::text like '%example.invalid%' or public.jc_subscription_tracking_v2('calendar',0)::text like '%Profil B%' then
    raise exception 'Private account leak';end if;
  perform public.jc_set_contact_day_v2(s,p,d,false);
  if public.jc_subscription_tracking_v2('followups',0)::text like '%"handled_today": true%' then
    raise exception 'Contact correction';end if;
  begin perform public.jc_set_contact_day_v2(s,p,d-1,true);raise exception 'Stale date';
    exception when serialization_failure then null;end;
  perform public.jc_renew_manual_v2(s,p,r,d+3,d+33);
  begin perform public.jc_set_contact_day_v2(s,p,d,true);raise exception 'Already renewed';
    exception when serialization_failure then null;end;
  select value into strict x from jsonb_array_elements(public.jc_subscription_tracking_v2('calendar',0)->'rows')
    where value->>'id'=s::text;
  if x->>'latest_activation_state' is distinct from 'pending' or x->>'latest_period_id' is distinct from r::text
      or x->>'latest_ends_on' is distinct from (d+33)::text then raise exception 'Next period';end if;
  perform public.jc_activate_period_v2(r);
  perform public.jc_set_suspended_v2(s,true);
  begin perform public.jc_change_offer_v2(s,p,new_id,np,'Autre',d,d+5,null,null,null);raise exception 'Stale form';
    exception when serialization_failure then null;end;

  -- Force the activation step to fail after creation. No new subscription may survive.
  begin perform public.jc_change_offer_v2(s,r,new_id,np,'Autre',d-10,d-1,null,null,null);
    raise exception 'Invalid activation accepted';
    exception when raise_exception then if sqlerrm<>'Invalid activation' then raise;end if;end;
  if (public.jc_subscription_detail_v2(s,0)->>'state') is distinct from 'suspended' or
     (public.jc_list_subscriptions_v2('','all',0,c)->>'count')::int<>2 then raise exception 'Partial replacement';end if;
  select unit_price into strict price from public.jc_prices where product_id='netflix' and duration='1 mois';
  perform public.jc_change_offer_v2(s,r,new_id,np,null,d,(d+interval '1 month')::date,'netflix','1 mois',price);
  perform public.jc_change_offer_v2(s,r,new_id,np,null,d,(d+interval '1 month')::date,'netflix','1 mois',price);
  begin perform public.jc_change_offer_v2(s,r,gen_random_uuid(),gen_random_uuid(),'Autre',d,d+2,null,null,null);
    raise exception 'Duplicate change';exception when serialization_failure then null;end;
  x:=public.jc_subscription_detail_v2(new_id,0);
  if x->>'state' is distinct from 'suspended' or x->>'note' is distinct from 'Profil B' or
    x->>'assigned_email' is distinct from 'Seat@example.invalid' or x->'periods'->0->>'activation_state' is distinct from 'activated' or
    (public.jc_subscription_detail_v2(s,0)->>'state') is distinct from 'archived' or
    (public.jc_subscription_detail_v2(s,0)->>'count')::int<>2 then raise exception 'Replacement history';end if;
  perform public.jc_set_suspended_v2(new_id,false);
  select value into strict x from jsonb_array_elements(public.jc_subscription_tracking_v2('accounts',0)->'rows')
    where value->>'id'=new_id::text;
  if x->>'capacity' is distinct from '4' or x->>'product_id' is distinct from 'netflix' then raise exception 'Capacity lost';end if;
end $$;
reset role;
rollback;
