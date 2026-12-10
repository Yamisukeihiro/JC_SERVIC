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
