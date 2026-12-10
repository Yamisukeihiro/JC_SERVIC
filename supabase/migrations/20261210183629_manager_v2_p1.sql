-- Manual receipt registration, allocation, and append-only correction.
-- Existing Store receipts are linked, never copied as new revenue.
create table jc_private.payment_corrections_v2 (
 event_id uuid primary key references jc_private.payment_events_v2(id),
 reason text not null check(length(trim(reason)) between 3 and 200),
 corrected_by uuid not null references auth.users(id),
 corrected_at timestamptz not null default now()
);
alter table jc_private.payment_corrections_v2 enable row level security;
revoke all on table jc_private.payment_corrections_v2 from public,anon,authenticated;
create trigger guard_payment_corrections_v2 before update or delete on jc_private.payment_corrections_v2 for each row execute function jc_private.guard_history_v2();

-- Reversals correct an allocation, not the underlying verified receipt.
create table jc_private.allocation_reversals_v2 (
 allocation_id uuid primary key references jc_private.payment_allocations_v2(id),
 reason text not null check(length(trim(reason)) between 3 and 200),
 actor_id uuid not null references auth.users(id),
 occurred_at timestamptz not null default now()
);
create table jc_private.payment_refunds_v2 (
 id uuid primary key,
 event_id uuid not null references jc_private.payment_events_v2(id),
 amount_xof integer not null check(amount_xof>0),
 reference text not null check(length(trim(reference)) between 3 and 120),
 reason text not null check(length(trim(reason)) between 3 and 200),
 actor_id uuid not null references auth.users(id),
 occurred_at timestamptz not null default now()
);
create unique index payment_refunds_v2_reference on jc_private.payment_refunds_v2(lower(trim(reference)));
create index payment_refunds_v2_event on jc_private.payment_refunds_v2(event_id);
alter table jc_private.allocation_reversals_v2 enable row level security;
alter table jc_private.payment_refunds_v2 enable row level security;
revoke all on table jc_private.allocation_reversals_v2,jc_private.payment_refunds_v2 from public,anon,authenticated;
create trigger guard_allocation_reversals_v2 before update or delete on jc_private.allocation_reversals_v2 for each row execute function jc_private.guard_history_v2();
create trigger guard_payment_refunds_v2 before update or delete on jc_private.payment_refunds_v2 for each row execute function jc_private.guard_history_v2();
create view jc_private.effective_allocations_v2 with (security_invoker=true) as
 select a.* from jc_private.payment_allocations_v2 a where not exists(select 1 from jc_private.allocation_reversals_v2 z where z.allocation_id=a.id) and not exists(select 1 from jc_private.payment_corrections_v2 z where z.event_id=a.event_id);
revoke all on jc_private.effective_allocations_v2 from public,anon,authenticated;
-- Reuse the existing serialization and client/order checks, but compute available balance after refunds and reversals.
create or replace function jc_private.validate_allocation_v2() returns trigger language plpgsql security invoker set search_path='' as $$
declare e jc_private.payment_events_v2%rowtype; c uuid; item uuid; period_order uuid; receipt_order uuid; available bigint; allocated bigint;
begin
 update jc_private.payment_events_v2 set allocation_revision=allocation_revision+1 where id=new.event_id returning * into e;
 if not found then raise exception 'Payment not found';end if;
 select s.customer_id,p.order_item_id into strict c,item from jc_private.subscription_periods_v2 p join jc_private.subscriptions_v2 s on s.id=p.subscription_id where p.id=new.period_id;
 if c<>e.customer_id then raise exception 'Payment/customer mismatch';end if;
 if e.store_payment_id is not null then
 select amount,order_id into strict available,receipt_order from public.jc_payments where id=e.store_payment_id;
 select order_id into period_order from public.jc_order_items where id=item;
 if period_order is distinct from receipt_order then raise exception 'Payment/order mismatch';end if;
 else
 if item is not null then raise exception 'Store period requires Store receipt';end if;
 available:=e.manual_amount_xof;
 end if;
 if exists(select 1 from jc_private.payment_corrections_v2 v where v.event_id=e.id) then raise exception 'Receipt corrected';end if;
 available:=available-(select coalesce(sum(amount_xof),0) from jc_private.payment_refunds_v2 where event_id=e.id);
 select coalesce(sum(amount_xof),0) into allocated from jc_private.effective_allocations_v2 where event_id=e.id;
 if allocated+new.amount_xof>available then raise exception 'Allocation exceeds verified amount';end if;
 return new;
end$$;

create function jc_private.record_receipt_v2(p_id uuid,p_period uuid,p_amount integer,p_method text,p_reference text,p_allocate integer,p_store uuid)
returns uuid language plpgsql security definer set search_path='' as $receipt$
declare actor uuid:=auth.uid(); c uuid; item uuid; receipt_order uuid; actual_order uuid; e jc_private.payment_events_v2%rowtype; r public.jc_payments%rowtype; ref text:=trim(p_reference);
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_id is null or p_period is null or p_allocate is null or p_allocate<=0 then raise exception 'Invalid allocation';end if;
 select s.customer_id,q.order_item_id into strict c,item from jc_private.subscription_periods_v2 q join jc_private.subscriptions_v2 s on s.id=q.subscription_id where q.id=p_period and q.activation_state<>'cancelled';
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,5));
 if p_store is null then
  if item is not null or p_amount is null or p_amount<=0 or p_amount>100000000 or p_allocate>p_amount or p_method is null or p_method not in ('wave','orange','moov','mtn','cash','card','other') or ref is null or length(ref) not between 3 and 120 then raise exception 'Invalid manual receipt';end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('receipt:'||p_method||':'||lower(ref),0));
  if exists(select 1 from public.jc_payments q where q.method::text=p_method and lower(trim(q.reference))=lower(ref)) then raise exception 'Reference already in Store';end if;
  if exists(select 1 from jc_private.payment_events_v2 q where q.id<>p_id and q.manual_method=p_method and lower(trim(q.manual_reference))=lower(ref)) then raise exception 'Reference already recorded';end if;
 else
  if item is null or p_amount is not null or p_method is not null or p_reference is not null then raise exception 'Use verified Store receipt only';end if;
  select * into strict r from public.jc_payments where id=p_store and verified_by is not null;
  select order_id into strict actual_order from public.jc_order_items where id=item;
  if r.order_id<>actual_order then raise exception 'Payment/order mismatch';end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('store-receipt:'||p_store::text,0));
  select * into e from jc_private.payment_events_v2 where store_payment_id=p_store;
  if found then p_id:=e.id;end if;
 end if;
 select * into e from jc_private.payment_events_v2 where id=p_id for update;
 if found then
  if e.customer_id<>c or e.store_payment_id is distinct from p_store or e.manual_amount_xof is distinct from p_amount or e.manual_method is distinct from p_method or e.manual_reference is distinct from ref then raise exception 'Receipt request conflict';end if;
  if exists(select 1 from jc_private.payment_corrections_v2 v where v.event_id=e.id) then raise exception 'Receipt corrected';end if;
 else
  insert into jc_private.payment_events_v2(id,customer_id,store_payment_id,manual_amount_xof,manual_method,manual_reference,verified_by) values(p_id,c,p_store,p_amount,p_method,ref,actor);
 end if;
 if exists(select 1 from jc_private.allocation_reversals_v2 z join jc_private.payment_allocations_v2 a on a.id=z.allocation_id where a.event_id=p_id and a.period_id=p_period) then raise exception 'Allocation reversed; select a different period';end if;
 if exists(select 1 from jc_private.payment_allocations_v2 a where a.event_id=p_id and a.period_id=p_period) then
  if not exists(select 1 from jc_private.payment_allocations_v2 a where a.event_id=p_id and a.period_id=p_period and a.amount_xof=p_allocate) then raise exception 'Allocation conflict';end if;
 else
  insert into jc_private.payment_allocations_v2(event_id,period_id,amount_xof,allocated_by) values(p_id,p_period,p_allocate,actor);
 end if;
 return p_id;
end $receipt$;

create function jc_private.correct_receipt_v2(p_event uuid,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $correction$
declare actor uuid:=auth.uid(); e jc_private.payment_events_v2%rowtype; why text:=trim(p_reason);
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if why is null or length(why) not between 3 and 200 then raise exception 'Reason required';end if;
 select * into strict e from jc_private.payment_events_v2 where id=p_event for update;
 if e.store_payment_id is not null then raise exception 'Store receipt correction must use Store reconciliation';end if;
 if exists(select 1 from jc_private.payment_refunds_v2 r where r.event_id=p_event) then raise exception 'Refunded receipt cannot be voided';end if;
 if exists(select 1 from jc_private.payment_corrections_v2 v where v.event_id=p_event and v.reason<>why) then raise exception 'Correction already recorded';end if;
 insert into jc_private.payment_corrections_v2(event_id,reason,corrected_by) values(p_event,why,actor) on conflict(event_id) do nothing;
 return p_event;
end $correction$;

create function jc_private.period_finance_v2(p_period uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $read$
declare result jsonb; item uuid; customer uuid;
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 select p.order_item_id,s.customer_id into strict item,customer from jc_private.subscription_periods_v2 p join jc_private.subscriptions_v2 s on s.id=p.subscription_id where p.id=p_period;
 select jsonb_build_object('period',p_period,'store',item is not null,
 'allocated',coalesce((select sum(a.amount_xof) from jc_private.effective_allocations_v2 a where a.period_id=p_period),0),
 'receipts',coalesce((select jsonb_agg(to_jsonb(q) order by q.verified_at desc,q.id) from (
 select e.id,a.id as allocation_id,e.verified_at,e.store_payment_id is not null as store,coalesce(e.manual_method,r.method::text) as method,coalesce(e.manual_reference,r.reference) as reference,a.amount_xof,v.reason as correction,z.reason as reversal,coalesce((select sum(rf.amount_xof) from jc_private.payment_refunds_v2 rf where rf.event_id=e.id),0) as refunded
 from jc_private.payment_allocations_v2 a join jc_private.payment_events_v2 e on e.id=a.event_id left join public.jc_payments r on r.id=e.store_payment_id left join jc_private.payment_corrections_v2 v on v.event_id=e.id left join jc_private.allocation_reversals_v2 z on z.allocation_id=a.id where a.period_id=p_period order by e.verified_at desc,e.id limit 100) q),'[]'::jsonb),
 'manual_receipts',coalesce((select jsonb_agg(to_jsonb(q) order by q.id) from (
 select e.id,e.manual_reference as reference,e.manual_method as method,e.manual_amount_xof as amount,e.manual_amount_xof-coalesce((select sum(a.amount_xof) from jc_private.effective_allocations_v2 a where a.event_id=e.id),0)-coalesce((select sum(rf.amount_xof) from jc_private.payment_refunds_v2 rf where rf.event_id=e.id),0) as remaining
 from jc_private.payment_events_v2 e where item is null and e.customer_id=customer and e.store_payment_id is null
 and not exists(select 1 from jc_private.payment_corrections_v2 v where v.event_id=e.id)
 and not exists(select 1 from jc_private.payment_allocations_v2 a where a.event_id=e.id and a.period_id=p_period)
 and e.manual_amount_xof>coalesce((select sum(a.amount_xof) from jc_private.effective_allocations_v2 a where a.event_id=e.id),0)+coalesce((select sum(rf.amount_xof) from jc_private.payment_refunds_v2 rf where rf.event_id=e.id),0)
 order by e.verified_at desc,e.id limit 100) q),'[]'::jsonb),
 'store_receipts',coalesce((select jsonb_agg(to_jsonb(q) order by q.id) from (
 select r.id,r.reference,r.amount from public.jc_payments r join public.jc_order_items i on i.order_id=r.order_id where i.id=item and r.verified_by is not null order by r.id limit 100) q),'[]'::jsonb))
 into result;
 return result;
end $read$;
revoke all on function jc_private.record_receipt_v2(uuid,uuid,integer,text,text,integer,uuid),jc_private.correct_receipt_v2(uuid,text),jc_private.period_finance_v2(uuid) from public,anon,authenticated;
grant execute on function jc_private.record_receipt_v2(uuid,uuid,integer,text,text,integer,uuid),jc_private.correct_receipt_v2(uuid,text),jc_private.period_finance_v2(uuid) to authenticated;
create function public.jc_record_receipt_v2(p_id uuid,p_period uuid,p_amount integer,p_method text,p_reference text,p_allocate integer,p_store uuid)
returns uuid language sql security invoker set search_path='' as $f$select jc_private.record_receipt_v2(p_id,p_period,p_amount,p_method,p_reference,p_allocate,p_store)$f$;
create function public.jc_correct_receipt_v2(p_event uuid,p_reason text)
returns uuid language sql security invoker set search_path='' as $f$select jc_private.correct_receipt_v2(p_event,p_reason)$f$;
create function public.jc_period_finance_v2(p_period uuid)
returns jsonb language sql stable security invoker set search_path='' as $f$select jc_private.period_finance_v2(p_period)$f$;
revoke all on function public.jc_record_receipt_v2(uuid,uuid,integer,text,text,integer,uuid),public.jc_correct_receipt_v2(uuid,text),public.jc_period_finance_v2(uuid) from public,anon,authenticated;
grant execute on function public.jc_record_receipt_v2(uuid,uuid,integer,text,text,integer,uuid),public.jc_correct_receipt_v2(uuid,text),public.jc_period_finance_v2(uuid) to authenticated;

create function jc_private.reverse_allocation_v2(p_allocation uuid,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $reverse$
declare actor uuid:=auth.uid(); event uuid; why text:=trim(p_reason);
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if why is null or length(why) not between 3 and 200 then raise exception 'Reason required';end if;
 select event_id into strict event from jc_private.payment_allocations_v2 where id=p_allocation;
 update jc_private.payment_events_v2 set allocation_revision=allocation_revision+1 where id=event;
 if exists(select 1 from jc_private.payment_corrections_v2 v where v.event_id=event) then raise exception 'Receipt corrected';end if;
 if exists(select 1 from jc_private.allocation_reversals_v2 z where z.allocation_id=p_allocation and z.reason<>why) then raise exception 'Reversal already recorded';end if;
 insert into jc_private.allocation_reversals_v2(allocation_id,reason,actor_id) values(p_allocation,why,actor) on conflict(allocation_id) do nothing;
 return p_allocation;
end $reverse$;
create function jc_private.record_refund_v2(p_id uuid,p_event uuid,p_amount integer,p_reference text,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $refund$
declare actor uuid:=auth.uid(); e jc_private.payment_events_v2%rowtype; old jc_private.payment_refunds_v2%rowtype; available bigint; ref text:=trim(p_reference); why text:=trim(p_reason);
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_id is null or p_amount is null or p_amount<=0 or ref is null or length(ref) not between 3 and 120 or why is null or length(why) not between 3 and 200 then raise exception 'Invalid refund';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,7));
 update jc_private.payment_events_v2 set allocation_revision=allocation_revision+1 where id=p_event returning * into e;
 if not found then raise exception 'Receipt not found';end if;
 if exists(select 1 from jc_private.payment_corrections_v2 v where v.event_id=p_event) then raise exception 'Receipt corrected';end if;
 select * into old from jc_private.payment_refunds_v2 where id=p_id;
 if found then
  if old.event_id<>p_event or old.amount_xof<>p_amount or old.reference<>ref or old.reason<>why then raise exception 'Refund request conflict';end if;
  return p_id;
 end if;
 if e.store_payment_id is null then available:=e.manual_amount_xof;
 else select amount into strict available from public.jc_payments where id=e.store_payment_id;end if;
 available:=available-(select coalesce(sum(amount_xof),0) from jc_private.effective_allocations_v2 where event_id=p_event)-(select coalesce(sum(amount_xof),0) from jc_private.payment_refunds_v2 where event_id=p_event);
 if p_amount>available then raise exception 'Reverse allocation before recording refund';end if;
 insert into jc_private.payment_refunds_v2(id,event_id,amount_xof,reference,reason,actor_id) values(p_id,p_event,p_amount,ref,why,actor);
 return p_id;
end $refund$;
revoke all on function jc_private.reverse_allocation_v2(uuid,text),jc_private.record_refund_v2(uuid,uuid,integer,text,text) from public,anon,authenticated;
grant execute on function jc_private.reverse_allocation_v2(uuid,text),jc_private.record_refund_v2(uuid,uuid,integer,text,text) to authenticated;
create function public.jc_reverse_allocation_v2(p_allocation uuid,p_reason text) returns uuid language sql security invoker set search_path='' as $f$select jc_private.reverse_allocation_v2(p_allocation,p_reason)$f$;
create function public.jc_record_refund_v2(p_id uuid,p_event uuid,p_amount integer,p_reference text,p_reason text) returns uuid language sql security invoker set search_path='' as $f$select jc_private.record_refund_v2(p_id,p_event,p_amount,p_reference,p_reason)$f$;
revoke all on function public.jc_reverse_allocation_v2(uuid,text),public.jc_record_refund_v2(uuid,uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.jc_reverse_allocation_v2(uuid,text),public.jc_record_refund_v2(uuid,uuid,integer,text,text) to authenticated;
-- P1 candidate: read-only operational and financial dashboard.
-- No payment is generated or inferred from the catalogue or historical import.
create function jc_private.dashboard_v2()
returns jsonb language plpgsql stable security definer set search_path='' as $dashboard$
declare d date:=(now() at time zone 'UTC')::date; result jsonb;
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 with statuses as (
 select s.id,s.customer_id,s.source,case
 when s.state<>'open' then s.state
 when p.id is not null then case when p.activation_state='pending' then 'pending_activation' when p.ends_on<=d+7 then 'due_soon' else 'active' end
 when exists(select 1 from jc_private.subscription_periods_v2 q where q.subscription_id=s.id and q.activation_state<>'cancelled' and q.starts_on>d) then 'planned'
 when exists(select 1 from jc_private.subscription_periods_v2 q where q.subscription_id=s.id and q.activation_state<>'cancelled' and q.ends_on<=d) then 'expired'
 else 'pending_activation' end as status,
 p.ends_on
 from jc_private.subscriptions_v2 s
 left join lateral(select x.id,x.activation_state,x.ends_on from jc_private.subscription_periods_v2 x where x.subscription_id=s.id and x.activation_state<>'cancelled' and x.starts_on<=d and x.ends_on>d order by x.starts_on desc,x.id limit 1) p on true
 ), counts as (
 select count(*) as total,count(distinct customer_id) as customers,count(*) filter(where status in ('active','due_soon')) as active,
 count(*) filter(where status='due_soon') as due_soon,count(*) filter(where status='expired') as expired,
 count(*) filter(where status='pending_activation') as pending_activation,count(*) filter(where status='planned') as planned,
 count(*) filter(where status in ('draft','suspended','cancelled','archived')) as other
 from statuses
 ), upcoming as (
 select count(*) filter(where ends_on<=d+1) as within_one_day,count(*) filter(where ends_on<=d+3) as within_three_days,
 count(*) filter(where ends_on<=d+7) as within_seven_days
 from statuses where status='due_soon'
 ), finance as (
 select
 (select coalesce(sum(amount),0) from public.jc_payments where verified_by is not null) as store_verified,
 (select coalesce(sum(manual_amount_xof),0) from jc_private.payment_events_v2 e where store_payment_id is null and not exists(select 1 from jc_private.payment_corrections_v2 v where v.event_id=e.id)) as manual_verified,
 (select coalesce(sum(a.amount_xof),0) from jc_private.effective_allocations_v2 a join jc_private.payment_events_v2 e on e.id=a.event_id where e.store_payment_id is not null) as store_allocated,
 (select coalesce(sum(a.amount_xof),0) from jc_private.effective_allocations_v2 a join jc_private.payment_events_v2 e on e.id=a.event_id where e.store_payment_id is null and not exists(select 1 from jc_private.payment_corrections_v2 v where v.event_id=e.id)) as manual_allocated,
 (select coalesce(sum(r.amount_xof),0) from jc_private.payment_refunds_v2 r join jc_private.payment_events_v2 e on e.id=r.event_id where e.store_payment_id is null) as manual_refunded,
 (select coalesce(sum(r.amount_xof),0) from jc_private.payment_refunds_v2 r join jc_private.payment_events_v2 e on e.id=r.event_id where e.store_payment_id is not null) as store_refunded,
 (select count(*) from jc_private.payment_events_v2 e where e.store_payment_id is null and not exists(select 1 from jc_private.payment_corrections_v2 v where v.event_id=e.id) and exists(select 1 from public.jc_payments p where p.method::text=e.manual_method and lower(trim(p.reference))=lower(trim(e.manual_reference)))) as reference_conflicts,
 (select count(*) from jc_private.subscription_periods_v2 where agreed_price_xof is null) as unknown_price_periods,
 (select count(*) from jc_private.subscription_periods_v2 p where not exists(select 1 from jc_private.effective_allocations_v2 a where a.period_id=p.id and not exists(select 1 from jc_private.payment_corrections_v2 v where v.event_id=a.event_id))) as unallocated_periods
 )
 select jsonb_build_object('today',d,'counts',to_jsonb(counts),'upcoming',to_jsonb(upcoming),'finance',to_jsonb(finance)) into result from counts cross join upcoming cross join finance;
 return result;
end $dashboard$;
revoke all on function jc_private.dashboard_v2() from public,anon,authenticated;
grant execute on function jc_private.dashboard_v2() to authenticated;
create function public.jc_dashboard_v2()
returns jsonb language sql stable security invoker set search_path='' as $dashboard_wrapper$select jc_private.dashboard_v2()$dashboard_wrapper$;
revoke all on function public.jc_dashboard_v2() from public,anon,authenticated;
grant execute on function public.jc_dashboard_v2() to authenticated;
