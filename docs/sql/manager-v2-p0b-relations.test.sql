\set ON_ERROR_STOP on
begin;
do $$declare c uuid; other_c uuid; s uuid; other_s uuid; p uuid; p2 uuid; other_p uuid; e uuid; d date:=current_date; actor uuid:='00000000-0000-0000-0000-000000000001'; t text;
begin
 foreach t in array array['payment_events_v2','payment_allocations_v2','contact_preferences_v2'] loop
 if not (select relrowsecurity from pg_class where oid=to_regclass('jc_private.'||t)) or has_table_privilege('anon','jc_private.'||t,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated','jc_private.'||t,'SELECT,INSERT,UPDATE,DELETE') then raise exception 'Private relation privileges';end if;
 end loop;
 insert into public.jc_customers(name,phone,created_by) values('CI contact','',actor) returning id into c;
 insert into public.jc_customers(name,phone,created_by) values('CI other','',actor) returning id into other_c;
 insert into jc_private.subscriptions_v2(customer_id,historical_label,source,state) values(c,'CI','manual','open') returning id into s;
 insert into jc_private.subscriptions_v2(customer_id,historical_label,source,state) values(other_c,'CI','manual','open') returning id into other_s;
 insert into jc_private.subscription_periods_v2(subscription_id,starts_on,ends_on) values(s,d,d+30) returning id into p;
 insert into jc_private.subscription_periods_v2(subscription_id,starts_on,ends_on) values(s,d+30,d+60) returning id into p2;
 insert into jc_private.subscription_periods_v2(subscription_id,starts_on,ends_on) values(other_s,d,d+30) returning id into other_p;
 insert into jc_private.payment_events_v2(customer_id,manual_amount_xof,manual_method,manual_reference,verified_by) values(c,3000,'wave','CI-verified',actor) returning id into e;
 insert into jc_private.payment_allocations_v2(event_id,period_id,amount_xof,allocated_by) values(e,p,2000,actor);
 begin insert into jc_private.payment_allocations_v2(event_id,period_id,amount_xof,allocated_by) values(e,p2,1001,actor);raise exception 'Excess allocation accepted';exception when raise_exception then if sqlerrm<>'Allocation exceeds verified amount' then raise;end if;end;
 begin insert into jc_private.payment_allocations_v2(event_id,period_id,amount_xof,allocated_by) values(e,other_p,1,actor);raise exception 'Wrong customer accepted';exception when raise_exception then if sqlerrm<>'Payment/customer mismatch' then raise;end if;end;
 insert into jc_private.payment_allocations_v2(event_id,period_id,amount_xof,allocated_by) values(e,p2,1000,actor);
 begin update jc_private.payment_events_v2 set manual_amount_xof=4000 where id=e;raise exception 'Receipt mutated';exception when raise_exception then if sqlerrm<>'Payment history is append-only' then raise;end if;end;
 begin delete from jc_private.payment_allocations_v2 where event_id=e;raise exception 'Allocation deleted';exception when raise_exception then if sqlerrm<>'History is append-only' then raise;end if;end;
 insert into jc_private.contact_preferences_v2(customer_id) values(c);
 begin update jc_private.contact_preferences_v2 set channel='email',reminder_opt_in=true where customer_id=c;raise exception 'Unconsented reminder accepted';exception when check_violation then null;end;
 update jc_private.contact_preferences_v2 set channel='email',email='ci@example.invalid',reminder_opt_in=true,consent_at=now() where customer_id=c;
 if exists(select 1 from public.jc_payments) then raise exception 'Existing financial ledger mutated';end if;
end$$;
rollback;
