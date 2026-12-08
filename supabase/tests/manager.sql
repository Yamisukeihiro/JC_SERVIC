\set ON_ERROR_STOP on
begin;
\ir ../proposals/payment_links.sql
\ir ../proposals/supplier_cost_allocations.sql
\ir ../proposals/automation_queue.sql
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
-- Explicitly enable team mode for the legacy role regression suite, in this rolled-back fixture only.
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
set role anon;
do $$begin
 begin perform * from public.jc_customers; raise exception 'Anonymous read allowed'; exception when insufficient_privilege then null; end;
 begin perform public.jc_create_customer('Test','+22670000000'); raise exception 'Anonymous RPC allowed'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$begin
 if (select count(*) from public.jc_products)<>0 then raise exception 'Non-staff read allowed'; end if;
 begin perform public.jc_create_customer('Test','+22670000000'); raise exception 'Non-staff write allowed'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
select set_config('request.jwt.claims','{"aal":"aal1","is_anonymous":true}',true);
do $$begin
 if public.jc_my_role() is not null or (select count(*) from public.jc_products)<>0 then raise exception 'Anonymous session bypass'; end if;
 begin perform public.jc_create_customer('Test','+22670000000'); raise exception 'Anonymous session write allowed'; exception when insufficient_privilege then null; end;
 begin perform jc_private.jc_create_customer('Test','+22670000000'); raise exception 'Private Anonymous session bypass'; exception when insufficient_privilege then null; end;
 begin perform public.jc_dashboard(); raise exception 'Dashboard Anonymous session bypass'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $$declare c uuid; o uuid; i uuid; begin
 if (public.jc_dashboard()->>'customerCount')::int<>0 then raise exception 'Dashboard initial count'; end if;
 if public.jc_my_role()<>'operator' or (select count(*) from public.jc_products)<>26 then raise exception 'Catalogue/role';end if;
 if (select count(*) from public.jc_prices)<>66 then raise exception 'Price count';end if;
 c:=public.jc_create_customer('Test CI','+22670000000');
 o:=public.jc_create_order(c,'[{"product_id":"netflix","duration":"3 mois (-5%)","quantity":2,"unit_price":1}]');
 perform set_config('jc.test.order',o::text,true);
 if (select total from public.jc_orders where id=o)<>17100 then raise exception 'Price tampering';end if;
 begin update public.jc_orders set total=1 where id=o;raise exception 'Direct write allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_create_order(c,'[{"product_id":"netflix","duration":"1 mois","quantity":0}]');raise exception 'Invalid quantity accepted';exception when raise_exception then if sqlerrm<>'Invalid item' then raise;end if;end;
 perform public.jc_set_order_status(o,'confirmed');
 if (public.jc_dashboard()->>'outstandingConfirmed')::int<>17100 then raise exception 'Dashboard balance';end if;
 begin perform public.jc_record_payment(o,17100,'wave','CI-1');raise exception 'Operator payment allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_set_order_status(o,'fulfilled');raise exception 'Unpaid fulfilment accepted';exception when raise_exception then if sqlerrm<>'Invalid transition' then raise;end if;end;
 if (select count(*) from public.jc_audit)<>0 then raise exception 'Operator audit visible';end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare o uuid:=current_setting('jc.test.order')::uuid; i uuid;begin
 perform public.jc_record_payment(o,10000,'wave','CI-1');
 begin perform public.jc_record_payment(o,8000,'wave','CI-2');raise exception 'Overpayment accepted';exception when raise_exception then if sqlerrm<>'Invalid payment amount' then raise;end if;end;
 begin perform public.jc_set_order_status(o,'cancelled');raise exception 'Paid cancellation accepted';exception when raise_exception then if sqlerrm<>'Invalid transition' then raise;end if;end;
 perform public.jc_record_payment(o,7100,'wave','CI-2');
 perform public.jc_set_order_status(o,'fulfilled');
 select id into i from public.jc_order_items where order_id=o;
 perform public.jc_activate_subscription(i,1,date '2026-12-07');
 if not exists(select 1 from public.jc_subscriptions where order_item_id=i and expires_on=date '2027-03-07') then raise exception 'Wrong expiry';end if;
 begin perform public.jc_activate_subscription(i,1,date '2026-12-07');raise exception 'Duplicate subscription';exception when unique_violation then null;end;
 if (public.jc_dashboard()->>'receivedAllTime')::int<>17100 then raise exception 'Dashboard paid total';end if;
 if (select count(*) from public.jc_audit)<7 then raise exception 'Audit missing';end if;
 declare annual uuid; annual_item uuid; cust uuid; begin
 select customer_id into cust from public.jc_orders where id=o;
 annual:=public.jc_create_order(cust,'[{"product_id":"canva","duration":"1 an (365 jours)","quantity":1}]');
 perform public.jc_set_order_status(annual,'confirmed');
 perform public.jc_record_payment(annual,5000,'wave','CI-ANNUAL');
 perform public.jc_set_order_status(annual,'fulfilled');
 select id into annual_item from public.jc_order_items where order_id=annual;
 perform public.jc_activate_subscription(annual_item,1,date '2027-03-01');
 if not exists(select 1 from public.jc_subscriptions where order_item_id=annual_item and expires_on=date '2028-02-29') then raise exception 'Wrong 365-day expiry';end if;
 end;
end$$;
reset role;
update jc_private.staff set enabled=false where role='operator';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin if (select count(*) from public.jc_orders)<>0 then raise exception 'Disabled staff access';end if;end$$;
reset role;
-- Drafts are a private, owner-only journal; never mutate active prices.
update jc_private.staff set enabled=true where role='operator';
set role anon;
do $$begin
 begin perform public.jc_price_draft_history('netflix','1 mois'); raise exception 'Anonymous history allowed'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $$begin
 begin perform public.jc_price_draft_history('netflix','1 mois');raise exception 'Operator history allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_save_price_draft(gen_random_uuid(),'netflix','1 mois',0,3000,3500,'Test CI');raise exception 'Operator draft allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"aal":"aal1","is_anonymous":true}',true);
do $$begin
 begin perform public.jc_save_price_draft(gen_random_uuid(),'netflix','1 mois',0,3000,3500,'Test CI');raise exception 'Anonymous session draft allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $$declare req uuid:=gen_random_uuid(); rev integer; h jsonb;begin
 begin perform * from jc_private.price_draft_revisions;raise exception 'Direct private read allowed';exception when insufficient_privilege then null;end;
 begin perform public.jc_save_price_draft(gen_random_uuid(),'netflix','1 mois',0,3000,0,'Test CI');raise exception 'Invalid price accepted';exception when raise_exception then if sqlerrm<>'Invalid draft' then raise;end if;end;
 rev:=public.jc_save_price_draft(req,'netflix','1 mois',0,3000,3500,'Test CI');
 if rev<>1 or public.jc_save_price_draft(req,'netflix','1 mois',0,3000,3500,'Test CI')<>1 then raise exception 'Draft idempotency';end if;
 begin perform public.jc_save_price_draft(req,'netflix','1 mois',0,3000,3600,'Test CI');raise exception 'Reused request accepted';exception when raise_exception then if sqlerrm<>'Request already used' then raise;end if;end;
 begin perform public.jc_save_price_draft(gen_random_uuid(),'netflix','1 mois',0,3000,3600,'Test CI');raise exception 'Stale revision accepted';exception when serialization_failure then null;end;
 begin perform public.jc_save_price_draft(gen_random_uuid(),'netflix','1 mois',1,3001,3600,'Test CI');raise exception 'Stale price accepted';exception when serialization_failure then null;end;
 if public.jc_save_price_draft(gen_random_uuid(),'netflix','1 mois',1,3000,null,'Discard CI')<>2 then raise exception 'Discard revision';end if;
 h:=public.jc_price_draft_history('netflix','1 mois');
 if (h->>'activePrice')::int<>3000 or jsonb_array_length(h->'history')<>2 or (h->'history'->0->>'revision')::int<>2 or h->'history'->0->'proposedPrice'<>'null'::jsonb or (h->'history'->1->>'proposedPrice')::int<>3500 then raise exception 'History mismatch';end if;
 if (select unit_price from public.jc_prices where product_id='netflix' and duration='1 mois')<>3000 or (select base_price from public.jc_products where id='netflix')<>3000 then raise exception 'Active price modified';end if;
 if (select count(*) from public.jc_audit where action like 'price_draft.%')<>2 then raise exception 'Audit mismatch';end if;
end$$;
reset role;
-- Candidate snapshots are immutable and never activate prices.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $$begin
 begin perform public.jc_catalogue_candidate_preview();raise exception 'Operator candidate allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare s jsonb; old_s jsonb; req uuid:=gen_random_uuid();req2 uuid:=gen_random_uuid();begin
 begin perform * from jc_private.catalogue_candidates;raise exception 'Direct candidate access';exception when insufficient_privilege then null;end;
 s:=public.jc_catalogue_candidate_preview();
 if jsonb_array_length(s->'products')<>26 or jsonb_array_length(s->'prices')<>66 then raise exception 'Snapshot coverage';end if;
 begin perform public.jc_create_catalogue_candidate(req,s,'Test CI');raise exception 'Empty candidate accepted';exception when raise_exception then if sqlerrm<>'No proposed change' then raise;end if;end;
 perform public.jc_save_price_draft(gen_random_uuid(),'netflix','1 mois',2,3000,3500,'Candidate CI');
 begin perform public.jc_create_catalogue_candidate(req,s,'Test CI');raise exception 'Stale snapshot accepted';exception when serialization_failure then null;end;
 s:=public.jc_catalogue_candidate_preview();
 begin perform public.jc_create_catalogue_candidate(req,s,'Test CI');raise exception 'Inconsistent draft accepted';exception when raise_exception then if sqlerrm<>'Inconsistent candidate formulas' then raise;end if;end;
 perform public.jc_save_price_draft(gen_random_uuid(),'netflix','3 mois (-5%)',0,8550,9975,'Candidate CI');
 perform public.jc_save_price_draft(gen_random_uuid(),'netflix','6 mois (-10%)',0,16200,18900,'Candidate CI');
 s:=public.jc_catalogue_candidate_preview();
 if public.jc_create_catalogue_candidate(req,s,'Test CI')<>req then raise exception 'Candidate not created';end if;
 if public.jc_create_catalogue_candidate(req,s,'Test CI')<>req then raise exception 'Candidate not idempotent';end if;
 old_s:=public.jc_catalogue_candidate_read(req);
 perform public.jc_save_price_draft(gen_random_uuid(),'netflix','1 mois',3,3000,3600,'Candidate CI 2');
 perform public.jc_save_price_draft(gen_random_uuid(),'netflix','3 mois (-5%)',1,8550,10260,'Candidate CI 2');
 perform public.jc_save_price_draft(gen_random_uuid(),'netflix','6 mois (-10%)',1,16200,19440,'Candidate CI 2');
 s:=public.jc_catalogue_candidate_preview();
 if s->>'parentId'<>req::text or public.jc_create_catalogue_candidate(req2,s,'Test CI 2')<>req2 then raise exception 'Candidate parent';end if;
 if public.jc_catalogue_candidate_read(req) is distinct from old_s then raise exception 'Snapshot mutated';end if;
 if jsonb_array_length(public.jc_catalogue_candidate_history())<>2 or public.jc_catalogue_candidate_history()->0->>'id'<>req2::text then raise exception 'Candidate history order';end if;
 if (select unit_price from public.jc_prices where product_id='netflix' and duration='1 mois')<>3000 then raise exception 'Candidate modified live price';end if;
 if (select count(*) from public.jc_audit where action='catalogue.candidate_created')<>2 then raise exception 'Candidate audit';end if;
end$$;
reset role;
-- Request deduplication and linked renewals (rollback fixture only).
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $$declare req uuid:=gen_random_uuid(); c uuid; o uuid; r uuid; s uuid; old_o uuid:=current_setting('jc.test.order')::uuid; payload jsonb;begin
 c:=public.jc_submit_operation(req,'customer','{"name":"Idempotence CI","phone":"+22670000009"}');
 if c<>public.jc_submit_operation(req,'customer','{"phone":"+22670000009","name":"Idempotence CI"}') then raise exception 'Customer replay';end if;
 begin perform public.jc_submit_operation(req,'customer','{"name":"Other","phone":"+22670000009"}');raise exception 'Changed replay accepted';exception when raise_exception then if sqlerrm<>'Request already used' then raise;end if;end;
 req:=gen_random_uuid();payload:=jsonb_build_object('customer_id',c,'items',jsonb_build_array(jsonb_build_object('product_id','netflix','duration','1 mois','quantity',1)));
 o:=public.jc_submit_operation(req,'order',payload);
 if o<>public.jc_submit_operation(req,'order',payload) or (select total from public.jc_orders where id=o)<>3000 then raise exception 'Order replay';end if;
 select s0.id into s from public.jc_subscriptions s0 join public.jc_order_items i on i.id=s0.order_item_id where i.order_id=old_o;
 -- Fixture date is fixed; create a second delivered unit in the past for portability.
 if not exists(select 1 from public.jc_subscriptions where id=s and starts_on<=(now() at time zone 'UTC')::date) then
  select id into r from public.jc_order_items where order_id=old_o;
  s:=public.jc_activate_subscription(r,2,(now() at time zone 'UTC')::date-1);
 end if;
 req:=gen_random_uuid();payload:=jsonb_build_object('subscription_id',s);r:=public.jc_submit_operation(req,'renewal',payload);
 if r<>public.jc_submit_operation(req,'renewal',payload) or (select total from public.jc_orders where id=r)<>8550 then raise exception 'Renewal replay';end if;
 begin perform public.jc_submit_operation(gen_random_uuid(),'renewal',payload);raise exception 'Duplicate renewal accepted';exception when unique_violation then null;end;
 perform public.jc_set_order_status(r,'cancelled');
 if public.jc_submit_operation(gen_random_uuid(),'renewal',payload)=r then raise exception 'Cancelled renewal reused';end if;
 begin perform * from jc_private.operation_requests;raise exception 'Request ledger exposed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claims','{"aal":"aal1","is_anonymous":true}',true);
do $$begin
 begin perform public.jc_submit_operation(gen_random_uuid(),'customer','{"name":"Denied","phone":"+22670000009"}');raise exception 'Anonymous session bypass';exception when insufficient_privilege then null;end;
end$$;
reset role;
-- Existing AAL2 sessions remain valid; password-only AAL1 is used for the rest of this fixture.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"aal":"aal2"}',true);
do $$begin if public.jc_my_role() is distinct from 'owner' then raise exception 'Existing AAL2 session rejected';end if;end$$;
select set_config('request.jwt.claims','{}',true);
do $$begin if public.jc_my_role() is not null then raise exception 'Missing assurance claim accepted';end if;end$$;
reset role;
-- Atomic grouped draft preparation.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $$declare req uuid:=gen_random_uuid(); expected jsonb; answer jsonb; current_expected jsonb;begin
 select jsonb_agg(jsonb_build_object('duration',duration,'live_price',unit_price,'revision',coalesce((public.jc_price_draft_history('netflix',duration)->'history'->0->>'revision')::int,0)) order by duration) into expected from public.jc_prices where product_id='netflix';
 answer:=public.jc_save_price_group(req,'netflix',3500,expected,'Groupe CI');
 if answer->>'changed'<>'3' or public.jc_save_price_group(req,'netflix',3500,expected,'Groupe CI')<>answer then raise exception 'Grouped replay';end if;
 if (public.jc_price_draft_history('netflix','3 mois (-5%)')->'history'->0->>'proposedPrice')::int<>9975 or (public.jc_price_draft_history('netflix','6 mois (-10%)')->'history'->0->>'proposedPrice')::int<>18900 then raise exception 'Grouped amounts';end if;
 begin perform public.jc_save_price_group(gen_random_uuid(),'netflix',4000,expected,'Stale CI');raise exception 'Stale group accepted';exception when serialization_failure then null;end;
 if (public.jc_price_draft_history('netflix','1 mois')->'history'->0->>'proposedPrice')::int<>3500 then raise exception 'Atomic conflict';end if;
 select jsonb_agg(jsonb_build_object('duration',duration,'live_price',unit_price,'revision',coalesce((public.jc_price_draft_history('netflix',duration)->'history'->0->>'revision')::int,0)) order by duration) into current_expected from public.jc_prices where product_id='netflix';
 if public.jc_save_price_group(gen_random_uuid(),'netflix',3000,current_expected,'Abandon groupe CI')->>'changed'<>'3' then raise exception 'Grouped discard';end if;
 if exists(select 1 from public.jc_prices where product_id='netflix' and (public.jc_price_draft_history('netflix',duration)->'history'->0->>'proposedPrice') is not null) then raise exception 'Draft not discarded';end if;
 if (select unit_price from public.jc_prices where product_id='netflix' and duration='1 mois')<>3000 then raise exception 'Live price changed';end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 begin perform public.jc_save_price_group(gen_random_uuid(),'netflix',3500,'[]','Denied');raise exception 'Operator group accepted';exception when insufficient_privilege then null;end;
 begin perform * from jc_private.price_draft_batches;raise exception 'Batch ledger exposed';exception when insufficient_privilege then null;end;
end$$;
reset role;
-- Private finance ledger.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $$declare req uuid:=gen_random_uuid(); d date:=(now() at time zone 'UTC')::date; a jsonb; b jsonb;begin
 a:=public.jc_finance_snapshot(d,d,0);
 if public.jc_record_expense(req,2500,'supplier',d,'Fournisseur CI','CI-EXP-1')<>req or public.jc_record_expense(req,2500,'supplier',d,'Fournisseur CI','CI-EXP-1')<>req then raise exception 'Expense replay';end if;
 b:=public.jc_finance_snapshot(d,d,0);
 if (b->>'spent')::bigint<>2500 or (b->>'count')::int<>1 or (b->>'net')::bigint<>(a->>'received')::bigint-2500 then raise exception 'Finance totals';end if;
 begin perform public.jc_record_expense(req,3000,'supplier',d,'Fournisseur CI','CI-EXP-1');raise exception 'Changed expense accepted';exception when raise_exception then if sqlerrm<>'Request already used' then raise;end if;end;
 begin perform public.jc_record_expense(gen_random_uuid(),2500,'supplier',d,'Fournisseur CI','CI-EXP-1');raise exception 'Duplicate reference accepted';exception when unique_violation then null;end;
 if public.jc_void_expense(req,'Erreur de saisie CI')<>req or public.jc_void_expense(req,'Erreur de saisie CI')<>req then raise exception 'Void replay';end if;
 b:=public.jc_finance_snapshot(d,d,0);
 if (b->>'spent')::bigint<>0 or (b->>'count')::int<>1 or b->'rows'->0->>'void_reason'<>'Erreur de saisie CI' then raise exception 'Void totals';end if;
 begin perform * from jc_private.expenses;raise exception 'Private expenses exposed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 begin perform public.jc_finance_snapshot(current_date,current_date,0);raise exception 'Operator finance read';exception when insufficient_privilege then null;end;
 begin perform public.jc_record_expense(gen_random_uuid(),100,'other',current_date,'Denied','Denied');raise exception 'Operator expense write';exception when insufficient_privilege then null;end;
end$$;
reset role;
\ir supplier-costs.sql
\ir automation-queue.sql
\ir payment-links.sql
\ir manager-single-owner.sql
rollback;
select 'Manager SQL checks passed' as result;
