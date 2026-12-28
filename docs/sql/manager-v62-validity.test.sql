-- Disposable database only. No real customers, emails or external services.
begin;
insert into jc_private.staff(user_id,role) values
 ('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role anon;
do $$ begin
  begin perform public.jc_account_expiry_v2(null,null,null,null);raise exception 'Anonymous lookup';
    exception when insufficient_privilege then null;end;
  begin perform public.jc_set_account_expiry_v2(null,null,null,null);raise exception 'Anonymous save';
    exception when insufficient_privilege then null;end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$ begin
  begin perform public.jc_account_expiry_v2(null,null,null,null);raise exception 'Operator lookup';
    exception when insufficient_privilege then null;end;
  begin perform public.jc_set_account_expiry_v2(null,null,null,null);raise exception 'Operator save';
    exception when insufficient_privilege then null;end;
end $$;
reset role;
update jc_private.manager_access set mode='owner_only',owner_id='00000000-0000-0000-0000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$
declare
  c uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid();
  b uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); j jsonb;
  d date:=(now() at time zone 'UTC')::date; k text:='seat@example.invalid::netflix';
begin
  begin perform 1 from jc_private.account_validity_v2; raise exception 'Private table readable';
    exception when insufficient_privilege then null;end;
  perform public.jc_create_customer_v2(c,'Client test',null);
  perform public.jc_create_subscription_v2(s,p,c,'Netflix — 1 mois',d-20,d+10,null,null,null,'Seat@example.invalid','');
  perform public.jc_activate_period_v2(p);
  perform public.jc_renew_manual_v2(s,p,gen_random_uuid(),d+10,d+40);
  perform public.jc_create_subscription_v2(b,gen_random_uuid(),c,'Spotify — 1 mois',d+2,d+32,null,null,null,'seat@example.invalid','');
  perform public.jc_create_subscription_v2(r,gen_random_uuid(),c,'Netflix — 3 mois',d+2,d+92,null,null,null,'seat@example.invalid','');
  perform public.jc_set_account_capacity_v2(s,k,null,4);
  begin perform public.jc_set_account_expiry_v2(b,k,null,d+3); raise exception 'Wrong service';
    exception when serialization_failure then null;end;
  begin perform public.jc_set_account_expiry_v2(s,k,null,'infinity'); raise exception 'Bad date';
    exception when invalid_parameter_value then null;end;
  if public.jc_set_account_expiry_v2(s,k,null,d+35) is distinct from d+35 then raise exception 'First save';end if;
  perform public.jc_set_account_expiry_v2(r,k,null,d+35);
  begin perform public.jc_set_account_expiry_v2(r,k,null,d+5);raise exception 'Stale update';
    exception when serialization_failure then null;end;
  if public.jc_account_expiry_v2(s,null,null,null) is distinct from d+35
    or public.jc_account_expiry_v2(r,null,null,null) is distinct from d+35
    or public.jc_account_expiry_v2(null,' SEAT@example.invalid ','netflix',null) is distinct from d+35
    or public.jc_account_expiry_v2(null,'seat@example.invalid',null,'Netflix — 2 mois') is distinct from d+35
    or public.jc_account_expiry_v2(b,null,null,null) is not null
    or public.jc_account_expiry_v2(s,'new@example.invalid',null,null) is not null
    then raise exception 'Wrong preview';end if;
  j:=public.jc_subscription_tracking_v2('accounts',0);
  if (select count(*) from jsonb_array_elements(j->'rows') where value->>'supplier_expires_on'=(d+35)::text
      and value->>'capacity'='4')<>2 then raise exception 'Wrong group';end if;
  if public.jc_subscription_tracking_v2('followups',0)::text like '%supplier_expires_on%'
    or public.jc_subscription_tracking_v2('calendar',0)::text like '%supplier_expires_on%'
    or public.jc_list_subscriptions_v2('','all',0,null)::text like '%supplier_expires_on%'
    then raise exception 'Leaked validity';end if;
  perform public.jc_set_account_expiry_v2(r,k,d+35,d+45);
  begin perform public.jc_set_account_expiry_v2(s,k,d+35,null);raise exception 'Stale removal';
    exception when serialization_failure then null;end;
  perform public.jc_set_suspended_v2(s,true);
  begin perform public.jc_set_account_expiry_v2(s,k,d+45,null);raise exception 'Suspended member';
    exception when serialization_failure then null;end;
  perform public.jc_set_suspended_v2(s,false);
  perform public.jc_set_account_expiry_v2(s,k,d+45,null);
  if public.jc_account_expiry_v2(s,null,null,null) is not null then raise exception 'Removal';end if;
  select value into strict j from jsonb_array_elements(public.jc_subscription_tracking_v2('accounts',0)->'rows')
    where value->>'id'=s::text;
  if j->>'capacity' is distinct from '4' or j->>'latest_ends_on' is distinct from (d+40)::text
    or j->>'ends_on' is distinct from (d+10)::text then raise exception 'Client or capacity changed';end if;
end $$;
reset role;
rollback;
