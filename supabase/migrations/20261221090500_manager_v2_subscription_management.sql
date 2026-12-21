-- JC Manager: owner-only account details, tracked date corrections and suspension.
-- Existing versions can continue to use the original creation RPCs.
alter table jc_private.subscription_events_v2
  add column correction_transaction xid8, add column prior_start date, add column prior_end date,
  add column corrected_start date, add column corrected_end date;

-- Period identity stays immutable. A date correction requires a matching append-only
-- record written by the owner in the very same transaction.
create or replace function jc_private.validate_subscription_period_v2() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare s jc_private.subscriptions_v2%rowtype; item_customer uuid; item_quantity integer; plan_service uuid; previous_end date;
begin
 if tg_op='UPDATE' and (new.subscription_id is distinct from old.subscription_id or new.id is distinct from old.id
   or new.previous_period_id is distinct from old.previous_period_id
   or new.plan_id is distinct from old.plan_id or new.order_item_id is distinct from old.order_item_id or new.unit_number is distinct from old.unit_number
   or new.agreed_price_xof is distinct from old.agreed_price_xof) then
  raise exception 'Period identity and dates are immutable';
 end if;
 if tg_op='UPDATE' and (new.starts_on,new.ends_on) is distinct from (old.starts_on,old.ends_on) then
  if not exists (
    select 1 from jc_private.subscription_events_v2 e
    where e.subscription_id=old.subscription_id and e.period_id=old.id and e.kind='corrected'
      and e.actor_id=auth.uid() and e.correction_transaction=pg_catalog.pg_current_xact_id()
      and (e.prior_start,e.prior_end,e.corrected_start,e.corrected_end)=
          (old.starts_on,old.ends_on,new.starts_on,new.ends_on)
  ) then raise exception 'Period identity and dates are immutable'; end if;
 end if;
 select * into strict s from jc_private.subscriptions_v2 where id=new.subscription_id for update;
 if new.plan_id is not null then
  select service_id into strict plan_service from jc_private.plans_v2 where id=new.plan_id;
  if s.service_id is distinct from plan_service then raise exception 'Plan/service mismatch'; end if;
 end if;
 if new.order_item_id is not null then
  select o.customer_id,i.quantity into strict item_customer,item_quantity from public.jc_order_items i join public.jc_orders o on o.id=i.order_id where i.id=new.order_item_id;
  if item_customer is distinct from s.customer_id or new.unit_number>item_quantity then raise exception 'Order/customer/unit mismatch'; end if;
 end if;
 if new.previous_period_id is not null then
  select ends_on into strict previous_end from jc_private.subscription_periods_v2 where id=new.previous_period_id and subscription_id=new.subscription_id;
  if new.starts_on < previous_end then raise exception 'Renewal overlaps previous period'; end if;
 end if;
 if new.activation_state <> 'cancelled' and exists(select 1 from jc_private.subscription_periods_v2 p where p.subscription_id=new.subscription_id and p.id<>new.id and p.activation_state<>'cancelled' and p.starts_on<new.ends_on and p.ends_on>new.starts_on) then
  raise exception 'Overlapping subscription periods';
 end if;
 return new;
end $$;

create function jc_private.create_subscription_v2(p_id uuid, p_period uuid, p_customer uuid, p_label text, p_start date, p_end date, p_product text, p_duration text, p_expected_price integer, p_email text, p_note text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  s jc_private.subscriptions_v2%rowtype;
  email text := btrim(coalesce(p_email,''));
  memo text := btrim(coalesce(p_note,''));
  existed boolean;
begin
  if actor is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if length(email)>254 or (email<>'' and email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')
     or length(memo)>4000 then raise exception 'Invalid account details' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,0));
  select * into s from jc_private.subscriptions_v2 where id=p_id for update;
  existed := found;
  if existed and (s.assigned_email,s.note) is distinct from (email,memo) then
    raise exception 'Request already used' using errcode='40001';
  end if;
  if p_product is null then
    perform jc_private.create_manual_v2(p_id,p_period,p_customer,p_label,p_start,p_end);
  else
    perform jc_private.save_catalogue_period_v2(p_id,p_period,p_customer,p_product,p_duration,p_expected_price,p_start,p_end,null);
  end if;
  if not existed then
    update jc_private.subscriptions_v2 set assigned_email=email,note=memo where id=p_id;
  end if;
  return p_id;
end $$;
revoke all on function jc_private.create_subscription_v2(uuid,uuid,uuid,text,date,date,text,text,integer,text,text) from public,anon,authenticated;
grant execute on function jc_private.create_subscription_v2(uuid,uuid,uuid,text,date,date,text,text,integer,text,text) to authenticated;

create function public.jc_create_subscription_v2(p_id uuid, p_period uuid, p_customer uuid, p_label text, p_start date, p_end date, p_product text, p_duration text, p_expected_price integer, p_email text, p_note text)
returns uuid language sql security invoker set search_path='' as $$
  select jc_private.create_subscription_v2(p_id,p_period,p_customer,p_label,p_start,p_end,p_product,p_duration,p_expected_price,p_email,p_note)
$$;
revoke all on function public.jc_create_subscription_v2(uuid,uuid,uuid,text,date,date,text,text,integer,text,text) from public,anon,authenticated;
grant execute on function public.jc_create_subscription_v2(uuid,uuid,uuid,text,date,date,text,text,integer,text,text) to authenticated;

create function jc_private.edit_account_v2(p_id uuid, p_email text, p_note text, p_old_email text, p_old_note text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  s jc_private.subscriptions_v2%rowtype;
  email text := btrim(coalesce(p_email,''));
  memo text := btrim(coalesce(p_note,''));
begin
  if actor is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  select * into strict s from jc_private.subscriptions_v2 where id=p_id for update;
  if s.state not in ('open','suspended') then raise exception 'Subscription is read only'; end if;
  if length(email)>254 or (email<>'' and email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')
     or length(memo)>4000 then raise exception 'Invalid account details' using errcode='22023'; end if;
  if (s.assigned_email,s.note) is not distinct from (email,memo) then return p_id; end if;
  if (s.assigned_email,s.note) is distinct from (p_old_email,p_old_note) then
    raise exception 'Stale details' using errcode='40001';
  end if;
  update jc_private.subscriptions_v2 set assigned_email=email,note=memo where id=p_id;
  insert into jc_private.subscription_events_v2(subscription_id,kind,actor_id) values(p_id,'corrected',actor);
  return p_id;
end $$;
revoke all on function jc_private.edit_account_v2(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function jc_private.edit_account_v2(uuid,text,text,text,text) to authenticated;

create function public.jc_edit_account_v2(p_id uuid, p_email text, p_note text, p_old_email text, p_old_note text)
returns uuid language sql security invoker set search_path='' as $$
  select jc_private.edit_account_v2(p_id,p_email,p_note,p_old_email,p_old_note)
$$;
revoke all on function public.jc_edit_account_v2(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.jc_edit_account_v2(uuid,text,text,text,text) to authenticated;

create function jc_private.set_suspended_v2(p_id uuid, p_suspended boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  s jc_private.subscriptions_v2%rowtype;

begin
  if actor is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  select * into strict s from jc_private.subscriptions_v2 where id=p_id for update;
  if s.state not in ('open','suspended') then raise exception 'Subscription is read only'; end if;
  if p_suspended is null then raise exception 'Missing state'; end if;
  if (s.state='suspended')=p_suspended then return p_id; end if;
  update jc_private.subscriptions_v2 set state=case when p_suspended then 'suspended' else 'open' end where id=p_id;
  insert into jc_private.subscription_events_v2(subscription_id,kind,actor_id)
    values(p_id,case when p_suspended then 'suspended' else 'resumed' end,actor);
  return p_id;
end $$;
revoke all on function jc_private.set_suspended_v2(uuid,boolean) from public,anon,authenticated;
grant execute on function jc_private.set_suspended_v2(uuid,boolean) to authenticated;

create function public.jc_set_suspended_v2(p_id uuid, p_suspended boolean)
returns uuid language sql security invoker set search_path='' as $$
  select jc_private.set_suspended_v2(p_id,p_suspended)
$$;
revoke all on function public.jc_set_suspended_v2(uuid,boolean) from public,anon,authenticated;
grant execute on function public.jc_set_suspended_v2(uuid,boolean) to authenticated;

create function jc_private.correct_period_v2(p_id uuid, p_period uuid, p_old_start date, p_old_end date, p_start date, p_end date)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  s jc_private.subscriptions_v2%rowtype;
  period jc_private.subscription_periods_v2%rowtype;
begin
  if actor is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  select * into strict s from jc_private.subscriptions_v2 where id=p_id for update;
  if s.state not in ('open','suspended') then raise exception 'Subscription is read only'; end if;
  select * into strict period from jc_private.subscription_periods_v2
    where subscription_id=p_id and id=p_period and activation_state<>'cancelled' for update;
  if p_start is null or p_end is null or p_start not between date '2000-01-01' and date '2100-01-01'
     or p_end<=p_start or p_end>(p_start+interval '24 months')::date then
    raise exception 'Invalid dates' using errcode='22023';
  end if;
  if (period.starts_on,period.ends_on)=(p_start,p_end) then return p_id; end if;
  if (period.starts_on,period.ends_on) is distinct from (p_old_start,p_old_end) then
    raise exception 'Stale period' using errcode='40001';
  end if;
  -- Keep the relative order of periods, even when the dates move past a gap.
  if exists(select 1 from jc_private.subscription_periods_v2 b
    where b.subscription_id=p_id and b.id<>p_period and b.activation_state<>'cancelled'
      and ((b.starts_on<period.starts_on and b.ends_on>p_start)
        or (b.starts_on>period.starts_on and b.starts_on<p_end))) then
    raise exception 'Period conflict' using errcode='23P01';
  end if;
  insert into jc_private.subscription_events_v2
    (subscription_id,period_id,kind,actor_id,correction_transaction,prior_start,prior_end,corrected_start,corrected_end)
    values(p_id,p_period,'corrected',actor,pg_catalog.pg_current_xact_id(),period.starts_on,period.ends_on,p_start,p_end);
  update jc_private.subscription_periods_v2 set starts_on=p_start,ends_on=p_end where id=p_period;
  return p_id;
end $$;
revoke all on function jc_private.correct_period_v2(uuid,uuid,date,date,date,date) from public,anon,authenticated;
grant execute on function jc_private.correct_period_v2(uuid,uuid,date,date,date,date) to authenticated;

create function public.jc_correct_period_v2(p_id uuid, p_period uuid, p_old_start date, p_old_end date, p_start date, p_end date)
returns uuid language sql security invoker set search_path='' as $$
  select jc_private.correct_period_v2(p_id,p_period,p_old_start,p_old_end,p_start,p_end)
$$;
revoke all on function public.jc_correct_period_v2(uuid,uuid,date,date,date,date) from public,anon,authenticated;
grant execute on function public.jc_correct_period_v2(uuid,uuid,date,date,date,date) to authenticated;
