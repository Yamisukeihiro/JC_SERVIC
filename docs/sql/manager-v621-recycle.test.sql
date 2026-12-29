-- Run only on the disposable CI database. Nothing leaves this transaction.
begin;
insert into jc_private.staff(user_id,role) values
 ('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role anon;
do $$ begin
 begin perform public.jc_manage_removal_v2(null,null,'purge',0,'open','SUPPRIMER');raise exception 'anonymous removal';
 exception when insufficient_privilege then null;end;
 begin perform public.jc_renew_account_v2(null,null,null,null,null);raise exception 'anonymous renewal';
 exception when insufficient_privilege then null;end;
 begin perform public.jc_account_coverage_v2(null,null,null,null);raise exception 'anonymous coverage';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$ begin
 begin perform public.jc_manage_removal_v2(null,null,'trash',0,'open',null);raise exception 'operator removal';
 exception when insufficient_privilege then null;end;
 begin perform public.jc_renew_account_v2(null,null,null,null,null);raise exception 'operator renewal';
 exception when insufficient_privilege then null;end;
 begin perform public.jc_account_coverage_v2(null,null,null,null);raise exception 'operator coverage';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
update jc_private.manager_access set mode='owner_only',owner_id='00000000-0000-0000-0000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
-- Invoke exactly as the UI does, with the last revision seen by the owner.
create function pg_temp.act(s uuid,p uuid,action text,confirmation text default null) returns void
language plpgsql as $$
declare j jsonb:=public.jc_subscription_detail_v2(s,0);
begin
 if public.jc_manage_removal_v2(s,p,action,(j->>'period_revision')::bigint,j->>'state',confirmation) is distinct from s then raise exception 'wrong subject';end if;
end $$;
do $$
declare
 c uuid:=gen_random_uuid();s uuid:=gen_random_uuid();a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();
 t uuid:=gen_random_uuid();r uuid:=gen_random_uuid();m uuid:=gen_random_uuid();j jsonb; rev bigint;
 k text:='example@example.invalid::netflix';d date:=(now() at time zone 'UTC')::date;
begin
 begin perform 1 from jc_private.lifecycle_actions_v2; raise exception 'private activity readable';
 exception when insufficient_privilege then null; end;
 perform public.jc_create_customer_v2(c,'V621 Test',null);
 perform public.jc_create_subscription_v2(s,a,c,'Netflix — 1 mois',d-10,d+15,null,null,null,'example@example.invalid','');
 perform public.jc_create_subscription_v2(t,r,c,'Netflix — 2 mois',d+18,d+48,null,null,null,'example@example.invalid','');
 perform public.jc_activate_period_v2(a);
 perform public.jc_set_account_expiry_v2(s,k,null,d+1);
 begin perform public.jc_renew_account_v2(s,k,d+1,d+4,d+4);raise exception 'zero duration';
 exception when invalid_parameter_value then null;end;
 begin perform public.jc_renew_account_v2(s,k,d+1,d,d+1);raise exception 'unchanged end';
 exception when invalid_parameter_value then null;end;
 begin perform public.jc_renew_account_v2(s,k,d,d+1,d+35);raise exception 'stale supplier end';
 exception when serialization_failure then null;end;
 begin perform public.jc_renew_account_v2(s,'other',d+1,d+1,d+35);raise exception 'wrong account';
 exception when serialization_failure then null;end;
 perform public.jc_renew_account_v2(s,k,d+1,d+4,d+34);
 perform public.jc_renew_account_v2(t,k,d+1,d+4,d+34);
 j:=public.jc_account_coverage_v2(t,null,null,null);
 if j->>'expires_on' is distinct from (d+34)::text or j#>>'{gaps,0,start}' is distinct from (d+1)::text or
   j#>>'{gaps,0,end}' is distinct from (d+4)::text then raise exception 'wrong gap';end if;
 j:=public.jc_subscription_tracking_v2('accounts',0);
 if (select count(*) from jsonb_array_elements(j->'rows') where value->>'supplier_gap'='true')<>1 or
    (select count(*) from jsonb_array_elements(j->'rows') where value->>'supplier_renewed_from'=(d+4)::text)<>2
    then raise exception 'wrong affected subscriptions';end if;
 perform public.jc_renew_account_v2(s,k,d+34,d+34,d+66);
 perform public.jc_set_account_expiry_v2(s,k,d+66,d+65);
 if public.jc_account_expiry_v2(t,null,null,null) is distinct from d+65 then raise exception 'manual correction';end if;
 if public.jc_subscription_tracking_v2('calendar',0)::text like '%supplier_gap%' then raise exception 'gap leak';end if;
 perform public.jc_renew_manual_v2(s,a,b,d+15,d+45);
 perform public.jc_activate_period_v2(b);
 rev:=(public.jc_subscription_detail_v2(s,0)->>'period_revision')::bigint;
 perform pg_temp.act(s,b,'cancel');
 j:=public.jc_subscription_detail_v2(s,0);
 if j#>>'{periods,0,id}'<>a::text or j#>>'{periods,1,activation_state}'<>'cancelled'
   or j#>>'{periods,1,activated_at}' is null then raise exception 'activation history lost';end if;
 begin perform public.jc_manage_removal_v2(s,null,'trash',rev,'open',null);raise exception 'stale subscription';
 exception when serialization_failure then null;end;
 select value into strict j from jsonb_array_elements(public.jc_list_subscriptions_v2('','all',0,c)->'rows') where value->>'id'=s::text;
 if j->>'latest_period_id' is distinct from a::text or j->>'ends_on' is distinct from (d+15)::text then raise exception 'cancelled renewal still selected';end if;
 perform pg_temp.act(s,b,'reinstate');
 perform pg_temp.act(s,b,'trash');
 if public.jc_list_subscriptions_v2('','trash',0,c)->>'count'<>'1' then raise exception 'period bin';end if;
 perform pg_temp.act(s,b,'restore');
 if public.jc_subscription_detail_v2(s,0)#>>'{periods,0,activation_state}'<>'activated' then raise exception 'restored pending instead of activated';end if;
 perform pg_temp.act(s,b,'trash');
 perform public.jc_renew_manual_v2(s,a,m,d+15,d+45);
 begin perform pg_temp.act(s,b,'restore');raise exception 'replacement overlap';
 exception when exclusion_violation then null;end;
 begin perform pg_temp.act(s,b,'purge','');raise exception 'missing confirmation';
 exception when invalid_parameter_value then null;end;
 perform pg_temp.act(s,b,'purge','SUPPRIMER');
 perform pg_temp.act(s,a,'trash');
 begin perform pg_temp.act(s,a,'purge','SUPPRIMER');raise exception 'parent deleted';
 exception when sqlstate 'JC003' then null;end;
 perform pg_temp.act(s,a,'restore');
 perform pg_temp.act(s,m,'cancel');
 perform pg_temp.act(s,m,'trash');
 perform pg_temp.act(s,m,'restore');
 if public.jc_subscription_detail_v2(s,0)#>>'{periods,1,activation_state}'<>'cancelled' then raise exception 'restore reactivated cancellation';end if;
 perform pg_temp.act(s,a,'cancel');
 if public.jc_subscription_detail_v2(s,0)->>'state'<>'cancelled' then raise exception 'last period left phantom activation';end if;
 perform pg_temp.act(s,a,'reinstate');
 perform public.jc_set_suspended_v2(s,true);
 perform pg_temp.act(s,a,'trash');
 perform pg_temp.act(s,a,'restore');
 if public.jc_subscription_detail_v2(s,0)->>'state'<>'suspended' then raise exception 'suspension lost';end if;
 perform public.jc_set_suspended_v2(s,false);
 begin perform pg_temp.act(s,null,'purge','SUPPRIMER');raise exception 'purge outside bin';
 exception when invalid_parameter_value then null;end;
 perform pg_temp.act(s,null,'trash');
 if public.jc_list_subscriptions_v2('','all',0,c)->>'count'<>'1' or public.jc_list_subscriptions_v2('','archived',0,c)->>'count'<>'0'
   or public.jc_list_subscriptions_v2('','trash',0,c)->>'count'<>'1' then raise exception 'incorrect bin';end if;
 begin perform pg_temp.act(s,a,'trash');raise exception 'nested trash';
 exception when sqlstate 'JC004' then null;end;
 perform pg_temp.act(s,null,'restore');
 perform public.jc_archive_subscription_v2(s);
 perform pg_temp.act(s,null,'trash');
 perform pg_temp.act(s,null,'restore');
 if public.jc_subscription_detail_v2(s,0)->>'state'<>'archived' then raise exception 'archive lost';end if;
 perform pg_temp.act(s,null,'unarchive');
 perform pg_temp.act(s,null,'trash');
 perform public.jc_archive_subscription_v2(t);
 perform public.jc_archive_customer_v2(c);
 begin perform pg_temp.act(s,null,'restore');raise exception 'archived customer restored';
 exception when sqlstate 'JC002' then null;end;
 perform public.jc_restore_customer_v2(c);
 perform pg_temp.act(s,null,'purge','SUPPRIMER');
 if public.jc_list_subscriptions_v2('','trash',0,c)->>'count'<>'0' or
    public.jc_list_subscriptions_v2('','archived',0,c)->>'count'<>'1' or
    not exists(select 1 from public.jc_find_customers_v2('V621 Test') where id=c)
    then raise exception 'unexpected cascade';end if;
 perform pg_temp.act(t,null,'unarchive');
 if public.jc_account_expiry_v2(t,null,null,null) is distinct from d+65 then raise exception 'supplier changed';end if;
end $$;
reset role;
do $$
declare t uuid; r uuid;
begin
 select p.id,p.subscription_id into strict r,t from jc_private.subscription_periods_v2 p
 join jc_private.subscriptions_v2 s on s.id=p.subscription_id where s.assigned_email='example@example.invalid' and p.activation_state='pending';
 begin delete from jc_private.subscription_periods_v2 where id=r;raise exception 'bypassed period guard';
 exception when others then if sqlerrm<>'Periods cannot be deleted' then raise; end if;end;
 begin delete from jc_private.subscription_events_v2 where period_id=r;raise exception 'bypassed history guard';
 exception when others then if sqlerrm<>'History is append-only' then raise; end if;end;
 update jc_private.subscriptions_v2 set source='migration' where id=t;
 perform pg_temp.act(t,null,'trash');
 begin perform pg_temp.act(t,null,'purge','SUPPRIMER');raise exception 'import removed';
 exception when sqlstate 'JC001' then null;end;
 if not exists(select 1 from jc_private.subscription_periods_v2 where id=r) then raise exception 'protected period gone';end if;
end $$;
rollback;
