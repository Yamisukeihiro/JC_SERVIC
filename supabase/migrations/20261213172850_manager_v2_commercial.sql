-- Keep service reminders independent from commercial counts. No historical write-back.
begin;

create view jc_private.order_settlements with (security_invoker=true) as
with receipts as (
  select p.order_id, sum(p.amount) as received, sum(coalesce(r.refunded,0)) as refunded
  from public.jc_payments p
  left join jc_private.payment_events_v2 e on e.store_payment_id=p.id
  left join (select event_id, sum(amount_xof) as refunded from jc_private.payment_refunds_v2 group by event_id) r on r.event_id=e.id
  where p.verified_by is not null
  group by p.order_id
)
select o.id, o.status, o.total, coalesce(r.received,0) as received, coalesce(r.refunded,0) as refunded,
  (o.status in ('confirmed','fulfilled') and o.total>0 and coalesce(r.received,0)=o.total and coalesce(r.refunded,0)=0) as paid
from public.jc_orders o left join receipts r on r.order_id=o.id;

-- An attestation confirms the exact set of effective allocations, never a catalogue price.
create table jc_private.manual_settlements (
  period_id uuid primary key references jc_private.subscription_periods_v2(id),
  allocation_ids uuid[] not null,
  amount_xof bigint not null check(amount_xof>0),
  confirmed_by uuid not null references auth.users(id),
  confirmed_at timestamptz not null default now()
);
alter table jc_private.manual_settlements enable row level security;
revoke all on jc_private.manual_settlements from public,anon,authenticated;

create view jc_private.manual_coverage with (security_invoker=true) as
with amounts as (
  select a.period_id, array_agg(a.id order by a.id) as ids, sum(a.amount_xof) as amount,
    bool_or(exists(select 1 from public.jc_payments pay
      where pay.method::text=e.manual_method and lower(trim(pay.reference))=lower(trim(e.manual_reference)))) as conflict
  from jc_private.effective_allocations_v2 a
  join jc_private.payment_events_v2 e on e.id=a.event_id
  where e.store_payment_id is null and e.verified_by is not null
  group by a.period_id
)
select p.id, a.ids, coalesce(a.amount,0) as amount, coalesce(a.conflict,false) as conflict,
  coalesce(not a.conflict and a.amount>0 and
    case when p.agreed_price_xof is not null then a.amount=p.agreed_price_xof
         else a.ids=m.allocation_ids and a.amount=m.amount_xof end,false) as paid
from jc_private.subscription_periods_v2 p
left join amounts a on a.period_id=p.id
left join jc_private.manual_settlements m on m.period_id=p.id
where p.order_item_id is null;
revoke all on jc_private.manual_coverage,jc_private.order_settlements from public,anon,authenticated;

create function jc_private.manual_settlement(p_period uuid,p_expected bigint,p_ids uuid[],p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare coverage record; price integer;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  select p.agreed_price_xof into strict price from jc_private.subscription_periods_v2 p
    join jc_private.subscriptions_v2 s on s.id=p.subscription_id
    where p.id=p_period and p.order_item_id is null
      and (p_confirm is null or (s.state='open' and p.activation_state<>'cancelled'))
    for update of p;
  select * into strict coverage from jc_private.manual_coverage where id=p_period;
  if p_confirm is not null then
    if price is not null or p_expected is distinct from coverage.amount
        or p_ids is distinct from coverage.ids or coverage.amount<=0 or coverage.conflict then
      raise exception 'Review allocations first';
    end if;
    if p_confirm then
      insert into jc_private.manual_settlements(period_id,allocation_ids,amount_xof,confirmed_by)
      values(p_period,coverage.ids,coverage.amount,auth.uid())
      on conflict(period_id) do update set allocation_ids=excluded.allocation_ids,
        amount_xof=excluded.amount_xof,confirmed_by=excluded.confirmed_by,confirmed_at=now();
    else
      delete from jc_private.manual_settlements where period_id=p_period;
    end if;
    insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),
      case when p_confirm then 'period.settled' else 'period.unsettled' end,p_period);
    select * into strict coverage from jc_private.manual_coverage where id=p_period;
  end if;
  return jsonb_build_object('amount',coverage.amount,'ids',coverage.ids,'paid',coverage.paid,
    'conflict',coverage.conflict,'price',price);
end $$;

create function jc_private.order_settlements_for(p_orders uuid[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if cardinality(p_orders)>50 or p_orders is null then raise exception 'Invalid page'; end if;
  return coalesce((select jsonb_object_agg(o.id,to_jsonb(o)) from jc_private.order_settlements o
    where o.id=any(p_orders)),'{}'::jsonb);
end $$;

create function jc_private.commercial_summary()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d date:=(now() at time zone 'Africa/Ouagadougou')::date; result jsonb;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  with orders as (select * from jc_private.order_settlements),
  -- An imported Store unit is governed only by its new period, even if archived.
  current_units as (
    select p.order_item_id, p.unit_number, p.id as period_id
    from jc_private.subscription_periods_v2 p join jc_private.subscriptions_v2 s on s.id=p.subscription_id
    where s.state='open' and p.activation_state='activated' and p.starts_on<=d and d<p.ends_on
    union all
    select l.order_item_id,l.unit_number,null::uuid
    from public.jc_subscriptions l
    where l.starts_on<=d and d<l.expires_on and not exists(
      select 1 from jc_private.subscription_periods_v2 p
      where p.order_item_id=l.order_item_id and p.unit_number=l.unit_number)
  ), active_units as (
    select u.order_item_id is null as manual, case when u.order_item_id is null then m.paid
      else o.paid and o.status='fulfilled' and i.months>0 end as paid
    from current_units u left join jc_private.manual_coverage m on m.id=u.period_id
    left join public.jc_order_items i on i.id=u.order_item_id
    left join orders o on o.id=i.order_id
  )
  select jsonb_build_object('today',d,
    'requests',count(*) filter(where status='pending'),
    'awaiting_payment',count(*) filter(where status='confirmed' and not paid and refunded=0),
    'paid_orders',count(*) filter(where paid),
    'to_deliver',count(*) filter(where paid and status='confirmed'),
    'active_store',(select count(*) from active_units where paid and not manual),
    'active_manual',(select count(*) from active_units where paid and manual),
    'unverified',(select count(*) from active_units where paid is not true))
  into result from orders;
  return result;
end $$;

create function public.jc_commercial_summary() returns jsonb language sql stable security invoker set search_path=''
as $$ select jc_private.commercial_summary() $$;
create function public.jc_order_settlements(p_orders uuid[]) returns jsonb language sql stable security invoker set search_path=''
as $$ select jc_private.order_settlements_for(p_orders) $$;
create function public.jc_manual_settlement(p_period uuid,p_expected bigint,p_ids uuid[],p_confirm boolean)
returns jsonb language sql security invoker set search_path=''
as $$ select jc_private.manual_settlement(p_period,p_expected,p_ids,p_confirm) $$;

revoke all on function jc_private.manual_settlement(uuid,bigint,uuid[],boolean),jc_private.order_settlements_for(uuid[]),
 jc_private.commercial_summary(),public.jc_commercial_summary(),public.jc_order_settlements(uuid[]),
 public.jc_manual_settlement(uuid,bigint,uuid[],boolean) from public,anon,authenticated;
grant execute on function jc_private.manual_settlement(uuid,bigint,uuid[],boolean),jc_private.order_settlements_for(uuid[]),
 jc_private.commercial_summary(),public.jc_commercial_summary(),public.jc_order_settlements(uuid[]),
 public.jc_manual_settlement(uuid,bigint,uuid[],boolean) to authenticated;
commit;
