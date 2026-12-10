\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role anon;
do $anon$begin
 begin perform public.jc_import_local_period_v2(null,null,null,null,null,null,null,false);raise exception 'Anonymous import allowed';exception when insufficient_privilege then null;end;
end $anon$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $operator$begin
 begin perform public.jc_import_local_period_v2(null,null,null,null,null,null,null,false);raise exception 'Operator import allowed';exception when insufficient_privilege then null;end;
end $operator$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $local_test$
declare c uuid; other uuid; lc uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); s uuid; renewed uuid:=gen_random_uuid(); last_period uuid; d date:=(now() at time zone 'UTC')::date; x jsonb;
begin
 c:=public.jc_create_customer_v2(gen_random_uuid(),'Local CI',null);
 other:=public.jc_create_customer_v2(gen_random_uuid(),'Autre CI',null);
 begin perform public.jc_import_local_period_v2(b,lc,a,c,'Service local',d,d+30,false);raise exception 'Missing parent accepted';exception when raise_exception then if sqlerrm<>'Import previous period first' then raise;end if;end;
 s:=public.jc_import_local_period_v2(a,lc,null,c,'Service local',d-30,d,true);
 if public.jc_import_local_period_v2(a,lc,null,c,'Service local',d-30,d,true)<>s then raise exception 'Retry duplicate';end if;
 begin perform public.jc_import_local_period_v2(a,lc,null,c,'Service local',d-31,d,true);raise exception 'Changed source accepted';exception when raise_exception then if sqlerrm<>'Import conflict' then raise;end if;end;
 begin perform public.jc_import_local_period_v2(b,lc,a,other,'Service local',d,d+30,false);raise exception 'Changed contact accepted';exception when raise_exception then if sqlerrm<>'Local customer already mapped' then raise;end if;end;
 begin perform public.jc_import_local_period_v2(b,gen_random_uuid(),a,c,'Service local',d,d+30,false);raise exception 'Wrong legacy contact accepted';exception when raise_exception then if sqlerrm<>'Previous legacy customer mismatch' then raise;end if;end;
 if public.jc_import_local_period_v2(b,lc,a,c,'Service local',d,d+30,false)<>s then raise exception 'History split';end if;
 x:=public.jc_subscription_detail_v2(s,0);
 if (x->>'count')::int<>2 or x->'periods'->0->>'previous_period_id'<>x->'periods'->1->>'id' or x->'periods'->0->>'activation_state'<>'pending' then raise exception 'Wrong imported history';end if;
 last_period:=(x->'periods'->0->>'id')::uuid;
 begin perform public.jc_renew_manual_v2(s,last_period,renewed,d+30,d+60);raise exception 'Unconfirmed current period renewed';exception when raise_exception then if sqlerrm<>'Invalid renewal' then raise;end if;end;
 perform public.jc_activate_period_v2(last_period);
 if public.jc_renew_manual_v2(s,last_period,renewed,d+30,d+60)<>renewed then raise exception 'Imported renewal failed';end if;
 if public.jc_renew_manual_v2(s,last_period,renewed,d+30,d+60)<>renewed then raise exception 'Renewal retry failed';end if;
 x:=public.jc_subscription_detail_v2(s,0);
 if (x->>'count')::int<>3 or x->'periods'->0->>'activation_state'<>'pending' then raise exception 'Renewal history lost';end if;
end $local_test$;
reset role;
do $integrity$begin
 if (select count(*) from jc_private.subscription_import_ledger_v2 where source='legacy_local')<>2 then raise exception 'Local ledger mismatch';end if;
 if (select count(*) from jc_private.local_customer_map_v2)<>1 or (select count(*) from jc_private.local_period_origin_v2)<>2 then raise exception 'Local identity mapping mismatch';end if;
 if exists(select 1 from public.jc_payments) or exists(select 1 from jc_private.subscription_periods_v2 where agreed_price_xof is not null) then raise exception 'Fabricated financial evidence';end if;
end $integrity$;
rollback;
