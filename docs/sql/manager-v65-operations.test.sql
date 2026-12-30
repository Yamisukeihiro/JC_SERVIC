-- Disposable database only. No live contact, notification or order.
begin;
insert into jc_private.staff(user_id,role) values
 ('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
update public.jc_products set availability='available' where id='netflix';

do $$
declare f record; n integer:=0;
begin
  for f in select oid,prosecdef,proname from pg_proc where pronamespace='public'::regnamespace
    and proname in ('jc_merge_customers_v2','jc_manage_customer_removal_v2','jc_list_email_accounts_v2',
    'jc_upsert_email_account_v2','jc_delete_email_account_v2','jc_migrate_email_account_v2','jc_delete_promotion_v33')
  loop
    n:=n+1;
    if f.prosecdef or has_function_privilege('anon',f.oid,'execute') or
       not has_function_privilege('authenticated',f.oid,'execute') then raise exception 'Unexpected access %',f.proname; end if;
  end loop;
  if n<>7 then raise exception 'Expected seven owner RPCs'; end if;
end $$;

set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$ begin
  begin perform public.jc_merge_customers_v2(null,null);raise exception 'operator merge';exception when insufficient_privilege then null;end;
  begin perform public.jc_manage_customer_removal_v2(null,'trash');raise exception 'operator trash';exception when insufficient_privilege then null;end;
  begin perform public.jc_list_email_accounts_v2();raise exception 'operator list';exception when insufficient_privilege then null;end;
  begin perform public.jc_upsert_email_account_v2(null,null,null,null,null,null,null,null);raise exception 'operator save';exception when insufficient_privilege then null;end;
  begin perform public.jc_delete_email_account_v2(null);raise exception 'operator delete';exception when insufficient_privilege then null;end;
  begin perform public.jc_migrate_email_account_v2(null,null,null,null);raise exception 'operator migration';exception when insufficient_privilege then null;end;
  begin perform public.jc_delete_promotion_v33(null,null,null);raise exception 'operator promotion';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$ begin
  begin perform public.jc_delete_promotion_v33(null,null,null);raise exception 'unknown actor';exception when insufficient_privilege then null;end;
  begin perform public.jc_manage_customer_removal_v2(null,null);raise exception 'unknown actor';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$
declare
  a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();c uuid:=gen_random_uuid();s uuid:=gen_random_uuid();
  p uuid:=gen_random_uuid();d date:=(now() at time zone 'UTC')::date;
begin
  perform public.jc_create_customer_v2(a,'Awa Fictive',null);
  perform public.jc_create_customer_v2(b,'Awa Fictive','+22670000001');
  perform public.jc_create_customer_v2(c,'Awa Fictive','+22670000002');
  perform public.jc_create_subscription_v2(s,p,b,'Netflix',d-1,d+30,null,null,null,'one@example.invalid','');
  perform public.jc_activate_period_v2(p);
  begin perform public.jc_manage_customer_removal_v2(b,'trash');raise exception 'subscriber trashed';exception when sqlstate 'JC001' then null;end;
  begin perform public.jc_merge_customers_v2(a,array[b,c]);raise exception 'multiple phones';exception when sqlstate 'JC002' then null;end;
  begin perform public.jc_merge_customers_v2(a,array[b,gen_random_uuid()]);raise exception 'partial merge';exception when serialization_failure then null;end;
  begin perform public.jc_merge_customers_v2(a,array[b],'+22670009999');raise exception 'invented phone';exception when serialization_failure then null;end;
  if public.jc_merge_customers_v2(a,array[b],'+226 70 00 00 01')<>a then raise exception 'merge id'; end if;
  if not exists(select 1 from public.jc_customers where id=a and phone='+22670000001')
     or not exists(select 1 from public.jc_customers where id=b and archived_at is not null)
     or not exists(select 1 from jsonb_array_elements(public.jc_list_subscriptions_v2('','all',0,a)->'rows') r where r->>'id'=s::text and r->>'status'='active')
    then raise exception 'wrong transfer'; end if;
  begin perform public.jc_merge_customers_v2(a,array[b]);raise exception 'stale merge';exception when serialization_failure then null;end;
  perform public.jc_manage_customer_removal_v2(b,'trash');
  perform public.jc_manage_customer_removal_v2(b,'restore');
  if not exists(select 1 from public.jc_customers where id=b and archived_at is not null and trashed_at is null) then raise exception 'restore archive';end if;
  begin perform public.jc_manage_customer_removal_v2(c,'purge','SUPPRIMER');raise exception 'direct deletion';exception when sqlstate 'JC001' then null;end;
  begin perform public.jc_manage_customer_removal_v2(c,null,'SUPPRIMER');raise exception 'null action';exception when invalid_parameter_value then null;end;
  perform public.jc_manage_customer_removal_v2(c,'trash');
  if exists(select 1 from public.jc_find_customers_v2('Awa Fictive') where id=c) then raise exception 'visible in picker';end if;
  begin perform public.jc_create_subscription_v2(gen_random_uuid(),gen_random_uuid(),c,'Netflix',d,d+30,null,null,null,'','');
    raise exception 'accepted trashed customer';
  exception when others then if sqlerrm='accepted trashed customer' then raise; end if; end;
  perform public.jc_manage_customer_removal_v2(c,'restore');
  if not exists(select 1 from public.jc_find_customers_v2('Awa Fictive') where id=c) then raise exception 'restore active';end if;
  perform public.jc_manage_customer_removal_v2(c,'trash');
  begin perform public.jc_manage_customer_removal_v2(c,'purge',null);raise exception 'missing confirmation';exception when invalid_parameter_value then null;end;
  perform public.jc_manage_customer_removal_v2(c,'purge','SUPPRIMER');
  if exists(select 1 from public.jc_customers where id=c) then raise exception 'customer remained';end if;
  perform public.jc_archive_subscription_v2(s);
  perform public.jc_manage_customer_removal_v2(a,'trash');
  begin perform public.jc_manage_customer_removal_v2(a,'purge','SUPPRIMER');raise exception 'lost history';exception when foreign_key_violation then null;end;
  perform public.jc_manage_customer_removal_v2(a,'restore');
end $$;
reset role;
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();o uuid:=gen_random_uuid();
begin
  perform public.jc_create_customer_v2(a,'Fictif Commande',null);
  perform public.jc_create_customer_v2(b,'Fictif Commande',null);
  insert into public.jc_orders(id,customer_id,total,created_by) values(o,b,3500,auth.uid());
  begin perform public.jc_manage_customer_removal_v2(b,'trash');raise exception 'order orphan';exception when sqlstate 'JC001' then null;end;
  perform public.jc_merge_customers_v2(a,array[b]);
  if not exists(select 1 from public.jc_orders where id=o and customer_id=a and total=3500) then raise exception 'order lost';end if;
end $$;
set role authenticated;
do $$
declare
  src text:='first@example.invalid';dst text:='second@example.invalid'; d date:=(now() at time zone 'UTC')::date;
  a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();c uuid:=gen_random_uuid();u uuid:=gen_random_uuid();
  s uuid:=gen_random_uuid();t uuid:=gen_random_uuid();x uuid:=gen_random_uuid(); y uuid:=gen_random_uuid();
  p uuid:=gen_random_uuid();old_id uuid;new_id uuid;other_id uuid;res jsonb;
begin
  perform public.jc_create_customer_v2(a,'Fictif A',null);
  perform public.jc_create_customer_v2(b,'Fictif B',null);
  perform public.jc_create_customer_v2(c,'Fictif C',null);
  perform public.jc_create_customer_v2(u,'Fictif D',null);
  perform public.jc_create_subscription_v2(s,p,a,'Netflix — 1 mois',d-1,d+30,null,null,null,src,'Profil 1');
  perform public.jc_activate_period_v2(p);
  perform public.jc_create_subscription_v2(t,gen_random_uuid(),b,'Netflix — 3 mois',d+3,d+95,null,null,null,src,'Profil 2');
  perform public.jc_create_subscription_v2(x,gen_random_uuid(),c,'Spotify',d,d+20,null,null,null,src,'Profil S');
  perform public.jc_create_subscription_v2(y,gen_random_uuid(),u,'Netflix',d,d+15,null,null,null,dst,'Profil 3');
  old_id:=public.jc_upsert_email_account_v2(null,upper(src),'Netflix',4,d+40,6000,'replace','Test');
  new_id:=public.jc_upsert_email_account_v2(null,dst,'Netflix',2,d+100,8000,'reserve','Test');
  other_id:=public.jc_upsert_email_account_v2(null,src,'Spotify',5,null,4000,'active','');
  if jsonb_array_length(public.jc_list_email_accounts_v2())<>3 then raise exception 'wrong account count';end if;
  begin perform public.jc_upsert_email_account_v2(null,src,'NETFLIX',5,null,0,'active','');raise exception 'duplicate account';exception when unique_violation then null;end;
  begin perform public.jc_delete_email_account_v2(old_id);raise exception 'account in use';exception when sqlstate 'JC001' then null;end;
  begin perform public.jc_migrate_email_account_v2(src,dst,'Netflix',array[s]);raise exception 'partial migration';exception when serialization_failure then null;end;
  begin perform public.jc_migrate_email_account_v2(src,dst,'Netflix',array[s,t,x]);raise exception 'wrong service';exception when serialization_failure then null;end;
  begin perform public.jc_migrate_email_account_v2(src,dst,'Netflix',array[s,t]);raise exception 'missing available seats';exception when sqlstate 'JC005' then null;end;
  perform public.jc_upsert_email_account_v2(new_id,dst,'Netflix',5,d,8000,'reserve','');
  begin perform public.jc_migrate_email_account_v2(src,dst,'Netflix',array[s,t]);raise exception 'expired target';exception when sqlstate 'JC004' then null;end;
  perform public.jc_upsert_email_account_v2(new_id,dst,'Netflix',5,d+100,8000,'reserve','');
  res:=public.jc_migrate_email_account_v2(src,dst,'Netflix',array[s,t],'retired');
  if res->>'migrated_count'<>'2' then raise exception 'wrong migrated count';end if;
  if not exists(select 1 from jsonb_array_elements(public.jc_subscription_tracking_v2('accounts',0)->'rows') r
      where r->>'id'=s::text and r->>'assigned_email'=dst and r->>'note'='Profil 1'
      and r->>'supplier_expires_on'=(d+100)::text and r->>'capacity'='5' and r->>'status'='active')
    or not exists(select 1 from jsonb_array_elements(public.jc_subscription_tracking_v2('accounts',0)->'rows') r
      where r->>'id'=x::text and r->>'assigned_email'=src and r->>'note'='Profil S')
    then raise exception 'wrong accounts after transfer';end if;
  perform public.jc_set_account_capacity_v2(s,dst||'::netflix',5,6);
  perform public.jc_renew_account_v2(s,dst||'::netflix',d+100,d+100,d+130);
  if not exists(select 1 from jsonb_array_elements(public.jc_list_email_accounts_v2()) r
      where r->>'id'=new_id::text and r->>'status'='active' and r->>'capacity'='6'
      and r->>'supplier_expires_on'=(d+130)::text and r->>'monthly_cost_xof'='8000') then raise exception 'out of sync';end if;
  perform public.jc_delete_email_account_v2(old_id);
  if jsonb_array_length(public.jc_list_email_accounts_v2())<>2 then raise exception 'delete account';end if;
  -- A typed label identical to a product title retains the manual seat key at a new address.
  select name into strict src from public.jc_products where id='netflix';
  dst:='manual@example.invalid';
  s:=gen_random_uuid();
  perform public.jc_create_subscription_v2(s,gen_random_uuid(),a,src,d,d+30,null,null,null,dst,'');
  perform public.jc_migrate_email_account_v2(dst,'new@example.invalid',src,array[s],'replace');
  if not exists(select 1 from jsonb_array_elements(public.jc_list_email_accounts_v2()) r
      join jsonb_array_elements(public.jc_subscription_tracking_v2('accounts',0)->'rows') q
      on r->>'account_key'=q->>'account_key' where q->>'id'=s::text and r->>'email'='new@example.invalid')
    then raise exception 'manual transfer split from registry';end if;
end $$;

do $$
declare
  a uuid:=gen_random_uuid(); t jsonb:='[{"productId":"netflix","duration":"1 mois"}]';
  x timestamptz:=now()+interval '1 day';y timestamptz:=now()+interval '2 days';
begin
  perform public.jc_save_promotion_v33(gen_random_uuid(),a,0,'Fictive',true,x,y,'percent',10,t);
  begin perform public.jc_delete_promotion_v33(a,1,'SUPPRIMER');raise exception 'scheduled';exception when sqlstate 'JC001' then null;end;
  perform public.jc_save_promotion_v33(gen_random_uuid(),a,1,'Fictive',true,x-interval '2 days',y,'percent',10,t);
  begin perform public.jc_delete_promotion_v33(a,2,'SUPPRIMER');raise exception 'active';exception when sqlstate 'JC001' then null;end;
  perform public.jc_save_promotion_v33(gen_random_uuid(),a,2,'Fictive',false,x,y,'percent',10,t);
  begin perform public.jc_delete_promotion_v33(a,3,null);raise exception 'confirmation';exception when invalid_parameter_value then null;end;
  begin perform public.jc_delete_promotion_v33(a,null,'SUPPRIMER');raise exception 'null version';exception when serialization_failure then null;end;
  begin perform public.jc_delete_promotion_v33(a,1,'SUPPRIMER');raise exception 'stale';exception when serialization_failure then null;end;
  perform public.jc_delete_promotion_v33(a,3,'SUPPRIMER');
  if jsonb_array_length(public.jc_promotion_history_v33(a))<>0 then raise exception 'revisions remained';end if;
  perform public.jc_save_promotion_v33(gen_random_uuid(),gen_random_uuid(),0,'Expirée',true,x-interval '4 days',y-interval '3 days','percent',10,t);
  select (v->>'id')::uuid into strict a from jsonb_array_elements(public.jc_list_promotions_v33()) v where v->>'name'='Expirée';
  perform public.jc_delete_promotion_v33(a,1,'SUPPRIMER');
end $$;
reset role;
rollback;
