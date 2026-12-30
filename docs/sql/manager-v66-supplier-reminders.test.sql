-- Isolated PostgreSQL only. No network, remote provider, real device or client.
begin;
insert into jc_private.staff(user_id,role) values
 ('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id)
 values(true,'owner_only','00000000-0000-0000-0000-000000000001');
update jc_private.push_config_v2 set public_key='B'||repeat('A',86),vault_id=gen_random_uuid(),enabled=true;

set local role anon;
do $$ begin
  begin perform public.jc_push_device_v3('status',null,null,null,null,null);
    raise exception 'Anonymous settings';exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$ begin
  begin perform public.jc_push_device_v3('suppliers','device',null,null,null,null);
    raise exception 'Operator read';exception when insufficient_privilege then null;end;
  begin perform public.jc_push_device_v3('save','device','{}',9,'{}',array[1]);
    raise exception 'Operator change';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$
declare
  a text:='https://fcm.googleapis.com/fcm/send/'||repeat('S',42);
  b text:='https://fcm.googleapis.com/fcm/send/'||repeat('T',42);
  d date:=(now() at time zone 'UTC')::date;
  x jsonb; c uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid();
  m text:='stock@example.invalid'; r uuid;
begin
  begin perform 1 from jc_private.scheduled_suppliers_v2(d,array[0]);
    raise exception 'Direct helper read';exception when insufficient_privilege then null;end;
  begin perform public.jc_push_device_v3('save',a,'{}',8,'{}','{}');
    raise exception 'Empty schedule';exception when invalid_parameter_value then null;end;
  begin perform public.jc_push_device_v3('save',a,'{}',8,'{}',array[2]);
    raise exception 'Bad offset';exception when invalid_parameter_value then null;end;
  begin perform public.jc_push_device_v3('save',a,array[0],8,'{}',array[null::integer]);
    raise exception 'Null day';exception when invalid_parameter_value then null;end;
  begin perform public.jc_push_device_v3('save',a,array[0],8,'{}',array[[1],[0]]);
    raise exception 'Nested days';exception when invalid_parameter_value then null;end;
  perform public.jc_push_device_v2('save',a,array[3],8,array[0]);
  x:=public.jc_push_device_v3('status',a,null,null,null,null);
  if x->'supplier_days'<>'[]'::jsonb or x->'days'<>'[3]'::jsonb or x->'start_days'<>'[0]'::jsonb then
    raise exception 'Legacy settings changed';end if;
  r:=public.jc_upsert_email_account_v2(null,m,'Netflix',4,d+7,1000,'reserve','Privé');
  perform public.jc_upsert_email_account_v2(null,m,'Spotify',4,d+3,1500,'active','Privé');
  perform public.jc_upsert_email_account_v2(null,'retired@example.invalid','Netflix',5,d,0,'retired','');
  perform public.jc_upsert_email_account_v2(null,'empty@example.invalid','Netflix',5,d,0,'replace','');
  perform public.jc_upsert_email_account_v2(null,'missing@example.invalid','Netflix',5,null,0,'reserve','');
  perform public.jc_upsert_email_account_v2(null,'past@example.invalid','Netflix',5,d-1,0,'reserve','');
  if public.jc_push_device_v3('suppliers',a,null,null,null,null)<>'[]'::jsonb then raise exception 'Unrequested';end if;
  x:=public.jc_push_device_v3('save',a,'{}',8,'{}',array[7,3,7]);
  if x->'supplier_days'<>'[7,3]'::jsonb or x->'days'<>'[]'::jsonb or x->'start_days'<>'[]'::jsonb
     or x::text like '%googleapis%' then raise exception 'Supplier only';end if;
  x:=public.jc_push_device_v3('suppliers',a,null,null,null,null);
  if jsonb_array_length(x)<>2 or x->0->>'service_family'<>'Spotify' or x->1->>'service_family'<>'Netflix'
    or x->0->>'committed_count'<>'0' or x->1->>'days_left'<>'7'
    or x::text ~ 'Privé|monthly_cost|notes|googleapis' then raise exception 'Directory coverage';end if;
  perform public.jc_push_device_v2('save',a,array[1],8,array[0]);
  if public.jc_push_device_v3('status',a,null,null,null,null)->'supplier_days'<>'[7,3]'::jsonb then
    raise exception 'Settings reset by older app';end if;
  perform public.jc_upsert_email_account_v2(r,m,'Netflix',4,d+37,1000,'reserve','');
  if jsonb_array_length(public.jc_push_device_v3('suppliers',a,null,null,null,null))<>1 then
    raise exception 'Renewed reserve';end if;
  perform public.jc_push_device_v3('save',b,'{}',9,'{}',array[1,0]);
  if public.jc_push_device_v3('suppliers',b,null,null,null,null)<>'[]'::jsonb then raise exception 'Other device';end if;
  perform public.jc_create_customer_v2(c,'Client confidentiel',null);
  perform public.jc_create_subscription_v2(s,p,c,'Netflix — 1 mois',d-3,d+1,null,null,null,'family@example.invalid','');
  perform public.jc_activate_period_v2(p);
  perform public.jc_renew_manual_v2(s,p,gen_random_uuid(),d+1,d+31);
  perform public.jc_create_subscription_v2(gen_random_uuid(),gen_random_uuid(),c,'Netflix — 3 mois',d+1,d+91,null,null,null,'family@example.invalid','');
  perform public.jc_set_account_expiry_v2(s,'family@example.invalid::netflix',null,d+1);
  x:=public.jc_push_device_v3('suppliers',b,null,null,null,null);
  if jsonb_array_length(x)<>1 or x->0->>'committed_count'<>'2' or x->0->>'days_left'<>'1'
    or x::text ~ 'confidentiel|customer|phone|notes|subscription_id' then raise exception 'Account grouping';end if;
  perform public.jc_renew_account_v2(s,'family@example.invalid::netflix',d+1,d+1,d+32);
  if public.jc_push_device_v3('suppliers',b,null,null,null,null)<>'[]'::jsonb then raise exception 'Renewed supplier';end if;
  perform public.jc_push_device_v3('save',a,'{}',8,'{}',array[3]);
  perform set_config('jc.test_device',a,true);
  perform set_config('jc.test_other',b,true);
end $$;
reset role;
do $$
declare
  d date:=(now() at time zone 'UTC')::date;
  t timestamptz:=(d+time '08:00') at time zone 'UTC';
  a text:=current_setting('jc.test_device');
  b text:=current_setting('jc.test_other');
  c uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); l uuid;
begin
  insert into jc_private.account_validity_v2(account_key,expires_on) values('orphan@example.invalid::netflix',d);
  if exists(select from jc_private.push_due_v2(t+interval '1 hour')) then raise exception 'Orphan or wrong hour';end if;
  if (select count(*) from jc_private.push_due_v2(t))<>1 then raise exception 'Supplier-only dispatch';end if;
  perform public.jc_push_device_v3('save',a,'{}',8,'{}',array[0]);
  if exists(select from jc_private.push_due_v2(t)) then raise exception 'Unexpected offset';end if;
  if not exists(select from jc_private.push_due_v2(t+interval '3 days')) then raise exception 'Day of expiry';end if;
  if exists(select from jc_private.push_due_v2(t+interval '4 days')) then raise exception 'Past date';end if;
  perform public.jc_push_device_v3('save',a,array[3],8,array[1],array[3]);
  perform public.jc_create_customer_v2(c,'Dernier test',null);
  perform public.jc_create_subscription_v2(gen_random_uuid(),p,c,'Test',d-27,d+3,null,null,null,'','');
  perform public.jc_activate_period_v2(p);
  if (select count(*) from jc_private.push_due_v2(t))<>1 then raise exception 'Not grouped';end if;
  select lease into strict l from jc_private.push_take_v2(t);
  if exists(select from jc_private.push_take_v2(t)) then raise exception 'Concurrent dispatch';end if;
  perform jc_private.push_finish_v2(l,d,false,503);
  select lease into strict l from jc_private.push_take_v2(t+interval '10 minutes');
  perform jc_private.push_finish_v2(l,d,false,201);
  if exists(select from jc_private.push_due_v2(t+interval '20 minutes')) then raise exception 'Duplicate';end if;
  perform public.jc_push_device_v3('save',a,array[0],8,'{}','{}');
  if public.jc_push_device_v3('suppliers',a,null,null,null,null)<>'[]'::jsonb then raise exception 'Opt-out';end if;
  perform public.jc_push_device_v3('remove',a,null,null,null,null);
  perform public.jc_push_device_v3('remove',b,null,null,null,null);
  if exists(select 1 from jc_private.push_devices_v2) then raise exception 'Unsubscribe';end if;
end $$;
rollback;
