\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role anon;
do $anon$begin
 begin perform public.jc_record_receipt_v2(null,null,null,null,null,null,null);raise exception 'Anonymous receipt accepted';exception when insufficient_privilege then null;end;
end $anon$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $operator$begin
 begin perform public.jc_period_finance_v2(null);raise exception 'Operator read allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_correct_receipt_v2(null,'CI');raise exception 'Operator correction allowed';exception when insufficient_privilege then null;end;
end $operator$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $test$
declare c uuid; c2 uuid; s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); d date:=(now() at time zone 'UTC')::date; x jsonb;
begin
 c:=public.jc_create_customer_v2(gen_random_uuid(),'Finance CI',null);
 c2:=public.jc_create_customer_v2(gen_random_uuid(),'Other Finance CI',null);
 perform public.jc_create_manual_v2(s,p,c,'Service CI',d,d+30);
 perform public.jc_activate_period_v2(p);
 perform public.jc_renew_manual_v2(s,p,p2,d+30,d+60);
 perform public.jc_create_manual_v2(gen_random_uuid(),other,c2,'Service CI',d,d+30);
 if public.jc_record_receipt_v2(e,p,3000,'wave','CI-V2-123',1000,null)<>e then raise exception 'Receipt failed';end if;
 perform public.jc_record_receipt_v2(e,p,3000,'wave','CI-V2-123',1000,null);
 begin perform public.jc_record_receipt_v2(gen_random_uuid(),p,3000,'wave','ci-v2-123',1000,null);raise exception 'Duplicate accepted';exception when raise_exception then if sqlerrm<>'Reference already recorded' then raise;end if;end;
 begin perform public.jc_record_receipt_v2(e,p2,3000,'wave','CI-V2-123',2001,null);raise exception 'Excess allocation accepted';exception when raise_exception then if sqlerrm<>'Allocation exceeds verified amount' then raise;end if;end;
 begin perform public.jc_record_receipt_v2(e,other,3000,'wave','CI-V2-123',1000,null);raise exception 'Wrong customer accepted';exception when raise_exception then if sqlerrm<>'Receipt request conflict' then raise;end if;end;
 x:=public.jc_period_finance_v2(p2);
 if (x->'manual_receipts'->0->>'remaining')::int<>2000 then raise exception 'Residual mismatch';end if;
 perform public.jc_record_receipt_v2(e,p2,3000,'wave','CI-V2-123',2000,null);
 x:=public.jc_dashboard_v2();
 if (x->'finance'->>'manual_verified')::int<>3000 or (x->'finance'->>'manual_allocated')::int<>3000 then raise exception 'Incorrect receipt totals';end if;
 perform public.jc_correct_receipt_v2(e,'Erreur de saisie CI');
 perform public.jc_correct_receipt_v2(e,'Erreur de saisie CI');
 x:=public.jc_period_finance_v2(p);
 if (x->>'allocated')::int<>0 or x->'receipts'->0->>'correction'<>'Erreur de saisie CI' then raise exception 'Correction history missing';end if;
 x:=public.jc_dashboard_v2();
 if (x->'finance'->>'manual_verified')::int<>0 or (x->'finance'->>'manual_allocated')::int<>0 then raise exception 'Corrected totals not neutralized';end if;
end $test$;
reset role;
do $integrity$begin
 if (select count(*) from jc_private.payment_events_v2)<>1 or (select count(*) from jc_private.payment_allocations_v2)<>2 or (select count(*) from jc_private.payment_corrections_v2)<>1 or exists(select 1 from public.jc_payments) then raise exception 'Receipt history or isolation mismatch';end if;
end $integrity$;
rollback;
