-- Disposable PostgreSQL only. No real push provider or customer.
begin;
insert into jc_private.staff(user_id,role) values
 ('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id)
 values(true,'owner_only','00000000-0000-0000-0000-000000000001');
set role anon;
do $$ begin
  begin perform public.jc_push_device_v2('status',null,null,null);raise exception 'Anonymous access';
  exception when insufficient_privilege then null;end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$ begin
  begin perform public.jc_push_device_v2('status',null,null,null);raise exception 'Operator access';
  exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$ begin
  if public.jc_push_device_v2('status',null,null,null)->>'key' is not null then raise exception 'Unconfigured';end if;
  begin perform 1 from jc_private.push_devices_v2; raise exception 'Read endpoints';
  exception when insufficient_privilege then null;end;
  begin perform jc_private.push_wake_v2();raise exception 'Wake';
  exception when insufficient_privilege then null;end;
end $$;
reset role;
update jc_private.push_config_v2 set public_key='B'||repeat('A',86),vault_id=gen_random_uuid(),enabled=true;
set role authenticated;
do $$
declare
  address text:='https://fcm.googleapis.com/fcm/send/'||repeat('A',40);
  d date:=(now() at time zone 'UTC')::date;
  c uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
  b uuid:=gen_random_uuid(); bp uuid:=gen_random_uuid(); x jsonb;
begin
  begin perform public.jc_push_device_v2('save','https://example.invalid/fcm/send/'||repeat('A',40),array[1],8);
    raise exception 'Invalid service';exception when check_violation then null;end;
  begin perform public.jc_push_device_v2('save',address,array[2],8);
    raise exception 'Invalid offset';exception when invalid_parameter_value then null;end;
  begin perform public.jc_push_device_v2('save',address,array[1],24);
    raise exception 'Invalid time';exception when invalid_parameter_value then null;end;
  x:=public.jc_push_device_v2('save',address,array[0,1,3,7],8);
  if x->>'active'<>'true' or x->>'hour'<>'8' or x::text like '%googleapis%' then raise exception 'Registration';end if;
  perform public.jc_push_device_v2('save',address,array[3,3,1,0],8);
  if public.jc_push_device_v2('status',address,null,null)->'days'<>'[3,1,0]'::jsonb then raise exception 'Offsets';end if;
  perform public.jc_create_customer_v2(c,'Test notifications',null);
  perform public.jc_create_subscription_v2(s,p,c,'Exemple',d-27,d+3,null,null,null,null,null);
  perform public.jc_activate_period_v2(p);
  perform public.jc_renew_manual_v2(s,p,r,d+3,d+33);
  perform public.jc_create_subscription_v2(b,bp,c,'Autre',d-27,d+1,null,null,null,null,null);
  perform public.jc_activate_period_v2(bp);
  perform public.jc_set_contact_day_v2(b,bp,d,true);
  perform set_config('jc.test_pair',b::text||','||bp::text,true);
end $$;
reset role;
do $$
declare
  t timestamptz:=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC' + interval '8 hours';
  pair uuid[]:=string_to_array(current_setting('jc.test_pair'),',')::uuid[];
  d date:=(now() at time zone 'UTC')::date;
  l uuid;
begin
  if exists(select from jc_private.push_due_v2(t)) then raise exception 'Contacted or renewed';end if;
  perform public.jc_set_contact_day_v2(pair[1],pair[2],d,false);
  if exists(select from jc_private.push_due_v2(t+interval '1 hour')) then raise exception 'Wrong hour';end if;
  perform public.jc_set_suspended_v2(pair[1],true);
  if exists(select from jc_private.push_due_v2(t)) then raise exception 'Suspended access';end if;
  perform public.jc_set_suspended_v2(pair[1],false);
  if not exists(select from jc_private.push_due_v2(t+interval '1 day')) then raise exception 'Day of expiration';end if;
  if exists(select from jc_private.push_due_v2(t+interval '2 days')) then raise exception 'Past expiration';end if;
  select lease into strict l from jc_private.push_take_v2(t);
  if exists(select from jc_private.push_take_v2(t)) then raise exception 'Double dispatch';end if;
  perform jc_private.push_finish_v2(l,d,false,503);
  select lease into strict l from jc_private.push_take_v2(t+interval '10 minutes');
  perform jc_private.push_finish_v2(l,d,false,201);
  if exists(select from jc_private.push_due_v2(t+interval '20 minutes')) then raise exception 'Already sent';end if;
  select lease into strict l from jc_private.push_take_v2(t+interval '1 day');
  perform jc_private.push_finish_v2(l,d+1,false,410);
  if exists(select from jc_private.push_devices_v2) then raise exception 'Expired endpoint';end if;
  perform public.jc_push_device_v2('save','https://web.push.apple.com/'||repeat('X',40),array[1],8);
  update jc_private.staff set enabled=false;
  if exists(select from jc_private.push_due_v2(t)) then raise exception 'Deactivated owner';end if;
  update jc_private.staff set enabled=true;
  perform public.jc_push_device_v2('remove','https://web.push.apple.com/'||repeat('X',40),null,null);
  if exists(select from jc_private.push_devices_v2) then raise exception 'Opt-out';end if;
end $$;
rollback;
