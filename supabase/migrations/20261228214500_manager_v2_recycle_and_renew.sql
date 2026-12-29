-- JC Manager V6.2.1. All lifecycle operations lock the subscription before a period.
-- No existing subscription, period, device or supplier date is modified by this migration.
alter table jc_private.subscriptions_v2
  add column trash_from text check (trash_from is null or
    (state='archived' and trash_from in ('open','suspended','cancelled','draft','archived'))),
  add column empty_from text check (empty_from in ('open','suspended')),
  add column archived_from text check (archived_from in ('open','suspended','cancelled','draft'));
alter table jc_private.subscription_periods_v2
  add column trash_from text check (trash_from is null or
    (activation_state='cancelled' and trash_from in ('pending','activated','cancelled')));
-- A cancelled extension does not consume the renewal slot of its predecessor.
create unique index one_live_renewal_v2 on jc_private.subscription_periods_v2(previous_period_id)
  where previous_period_id is not null and activation_state <> 'cancelled';
alter table jc_private.subscription_periods_v2 drop constraint subscription_periods_v2_previous_period_id_key;

-- Durable, non-personalized proof of the exact action authorized by the owner.
-- Intentionally no customer name, account, contact, note, amount or dates of service.
create table jc_private.lifecycle_actions_v2 (
  id bigint generated always as identity primary key,
  subscription_id uuid not null,
  period_id uuid,
  actor_id uuid not null,
  action text not null check(action in ('trash','restore','cancel','reinstate','purge','unarchive')),
  action_tx xid8 not null default pg_catalog.pg_current_xact_id(),
  occurred_at timestamptz not null default clock_timestamp()
);
create index lifecycle_action_tx_v2 on jc_private.lifecycle_actions_v2(action_tx,subscription_id);
alter table jc_private.lifecycle_actions_v2 enable row level security;
revoke all on jc_private.lifecycle_actions_v2 from public,anon,authenticated;
create trigger immutable_lifecycle_v2 before update or delete on jc_private.lifecycle_actions_v2
  for each row execute function jc_private.guard_history_v2();

-- Only an explicit purge in this very transaction may remove an ordinary tracking event.
-- Imports, settlements, payments and their append-only protections are left intact.
create function jc_private.guard_removal_event_v2() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='DELETE' and exists (
    select 1 from jc_private.lifecycle_actions_v2 a
    where a.action_tx=pg_catalog.pg_current_xact_id() and a.actor_id=auth.uid()
      and a.subscription_id=old.subscription_id and a.action='purge'
      and (a.period_id is null or a.period_id=old.period_id)
  ) then return old; end if;
  raise exception 'History is append-only';
end $$;
revoke all on function jc_private.guard_removal_event_v2() from public,anon,authenticated;
drop trigger guard_events_v2 on jc_private.subscription_events_v2;
create trigger guard_events_v2 before update or delete on jc_private.subscription_events_v2
  for each row execute function jc_private.guard_removal_event_v2();

create or replace function jc_private.serialize_period_v2() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='DELETE' then
    if not exists (
      select 1 from jc_private.lifecycle_actions_v2 a
      where a.action_tx=pg_catalog.pg_current_xact_id() and a.actor_id=auth.uid()
        and a.subscription_id=old.subscription_id and a.action='purge'
        and (a.period_id is null or (a.period_id=old.id and old.trash_from is not null))
    ) then raise exception 'Periods cannot be deleted'; end if;
    return old;
  end if;
  if tg_op='UPDATE' and old.activation_state='activated' and
    (new.activated_at is distinct from old.activated_at or new.activated_by is distinct from old.activated_by
      or new.activation_state='pending') then raise exception 'Activation history is immutable'; end if;
  if tg_op='UPDATE' and old.activation_state='cancelled' and new is distinct from old then
    if (to_jsonb(new)-'activation_state'-'trash_from') is distinct from
       (to_jsonb(old)-'activation_state'-'trash_from') or not exists (
      select 1 from jc_private.lifecycle_actions_v2 a
      where a.action_tx=pg_catalog.pg_current_xact_id() and a.actor_id=auth.uid()
        and a.subscription_id=old.subscription_id and a.period_id=old.id
        and ((a.action='trash' and old.trash_from is null and new.trash_from='cancelled' and new.activation_state='cancelled')
          or (a.action='restore' and new.trash_from is null and new.activation_state=old.trash_from)
          or (a.action='reinstate' and old.trash_from is null and new.trash_from is null
              and new.activation_state=case when old.activated_at is null then 'pending' else 'activated' end))
    ) then raise exception 'Cancelled period is immutable'; end if;
  end if;
  update jc_private.subscriptions_v2 set period_revision=period_revision+1 where id=new.subscription_id;
  if tg_op='INSERT' and new.previous_period_id is not null and new.activation_state<>'cancelled'
    and new.previous_period_id is distinct from (select p.id from jc_private.subscription_periods_v2 p
      where p.subscription_id=new.subscription_id and p.activation_state<>'cancelled'
      order by p.ends_on desc,p.id limit 1) then
    raise exception 'Renew latest period first' using errcode='40001';
  end if;
  return new;
end $$;

create function jc_private.manage_removal_v2(p_id uuid,p_period uuid,p_action text,p_revision bigint,p_state text,p_confirm text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  s jc_private.subscriptions_v2%rowtype;
  item jc_private.subscription_periods_v2%rowtype;
  target text;
  customer_archived boolean;
begin
  if actor is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_action is null or p_action not in ('trash','restore','cancel','reinstate','purge','unarchive')
     or (p_period is null and p_action in ('cancel','reinstate'))
     or (p_period is not null and p_action='unarchive') then
    raise exception 'Invalid action' using errcode='22023';
  end if;
  select * into s from jc_private.subscriptions_v2 where id=p_id for update;
  if not found or s.period_revision is distinct from p_revision or
    p_state is distinct from (case when s.trash_from is not null then 'trash' else s.state end) then
    raise exception 'Refresh subscription' using errcode='40001';
  end if;
  if p_period is not null then
    if s.trash_from is not null then raise exception 'Restore subscription first' using errcode='JC004'; end if;
    select * into item from jc_private.subscription_periods_v2 where subscription_id=s.id and id=p_period for update;
    if not found then raise exception 'Refresh period' using errcode='40001'; end if;
  end if;
  if p_action in ('restore','reinstate','unarchive') then
    select archived_at is not null into customer_archived from public.jc_customers where id=s.customer_id for share;
    if customer_archived and not (p_action='restore' and p_period is null and s.trash_from='archived') then
      raise exception 'Restore customer first' using errcode='JC002';
    end if;
  end if;

  if p_action='purge' then
    if p_confirm is distinct from 'SUPPRIMER' or
       (p_period is null and s.trash_from is null) or
       (p_period is not null and item.trash_from is null) then
      raise exception 'Trash and confirmation required' using errcode='22023';
    end if;
    if s.source<>'manual' or s.replaces_id is not null or
       exists(select 1 from jc_private.subscriptions_v2 child where child.replaces_id=s.id) or exists(
      select 1 from jc_private.subscription_periods_v2 p
      where p.subscription_id=s.id and (p_period is null or p.id=p_period) and (
        p.order_item_id is not null or p.agreed_price_xof is not null or
        exists(select 1 from jc_private.manual_settlements m where m.period_id=p.id) or
        exists(select 1 from jc_private.payment_allocations_v2 a where a.period_id=p.id) or
        exists(select 1 from jc_private.subscription_import_ledger_v2 i where i.period_id=p.id)
      )
    ) then raise exception 'Protected history' using errcode='JC001'; end if;
    if p_period is not null and exists(select 1 from jc_private.subscription_periods_v2 p
        where p.previous_period_id=p_period) then
      raise exception 'Dependent renewal' using errcode='JC003';
    end if;
  end if;

  insert into jc_private.lifecycle_actions_v2(subscription_id,period_id,actor_id,action)
    values(s.id,p_period,actor,p_action);
  if p_action='purge' then
    delete from jc_private.contact_days_v2 c using jc_private.subscription_periods_v2 p
      where p.subscription_id=s.id and p.id=c.period_id and (p_period is null or p.id=p_period);
    delete from jc_private.subscription_events_v2 e
      where e.subscription_id=s.id and (p_period is null or e.period_id=p_period);
    delete from jc_private.subscription_periods_v2 p
      where p.subscription_id=s.id and (p_period is null or p.id=p_period);
    if p_period is null then
      delete from jc_private.subscriptions_v2 where id=s.id;
    else
      update jc_private.subscriptions_v2 set period_revision=period_revision+1 where id=s.id;
    end if;
    return s.id;
  end if;

  if p_period is null then
    if p_action='trash' and s.trash_from is null then
      update jc_private.subscriptions_v2 set trash_from=state,state='archived',period_revision=period_revision+1 where id=s.id;
    elsif p_action='restore' and s.trash_from is not null then
      update jc_private.subscriptions_v2 set state=trash_from,trash_from=null,period_revision=period_revision+1 where id=s.id;
    elsif p_action='unarchive' and s.state='archived' and s.trash_from is null then
      if exists(select 1 from jc_private.subscriptions_v2 c where c.replaces_id=s.id) then
        raise exception 'Replaced offer' using errcode='JC005';
      end if;
      update jc_private.subscriptions_v2 set state=coalesce(archived_from,'open'),archived_from=null,
        period_revision=period_revision+1 where id=s.id;
    else raise exception 'Refresh state' using errcode='40001';
    end if;
    return s.id;
  end if;

  if s.state not in ('open','suspended','cancelled') then
    raise exception 'Restore subscription first' using errcode='JC004';
  end if;
  if p_action in ('cancel','trash') and item.trash_from is null and
      (p_action='trash' or item.activation_state<>'cancelled') then
    update jc_private.subscription_periods_v2
      set trash_from=case when p_action='trash' then activation_state end,activation_state='cancelled'
      where id=p_period;
    if item.activation_state<>'cancelled' then
      insert into jc_private.subscription_events_v2(subscription_id,period_id,kind,actor_id)
        values(s.id,p_period,'cancelled',actor);
    end if;
    if s.state in ('open','suspended') and not exists(select 1 from jc_private.subscription_periods_v2 p
      where p.subscription_id=s.id and p.activation_state<>'cancelled') then
      update jc_private.subscriptions_v2 set empty_from=state,state='cancelled' where id=s.id;
    end if;
  elsif (p_action='restore' and item.trash_from is not null) or
        (p_action='reinstate' and item.activation_state='cancelled' and item.trash_from is null) then
    target:=coalesce(item.trash_from,case when item.activated_at is null then 'pending' else 'activated' end);
    if target<>'cancelled' and exists(select 1 from jc_private.subscription_periods_v2 p
       where p.subscription_id=s.id and p.id<>item.id and p.activation_state<>'cancelled'
        and ((p.starts_on<item.ends_on and item.starts_on<p.ends_on)
         or p.previous_period_id=item.previous_period_id or (p.id=item.previous_period_id and p.ends_on>item.starts_on)
         or (p.previous_period_id=item.id and p.starts_on<item.ends_on))) then
      raise exception 'Replacement or overlap' using errcode='23P01';
    end if;
    update jc_private.subscription_periods_v2 set trash_from=null,activation_state=target where id=item.id;
    if target<>'cancelled' and s.state='cancelled' and s.empty_from is not null then
      update jc_private.subscriptions_v2 set state=empty_from,empty_from=null where id=s.id;
    end if;
  else raise exception 'Refresh period' using errcode='40001';
  end if;
  return s.id;
end $$;

create function public.jc_manage_removal_v2(p_id uuid,p_period uuid,p_action text,p_revision bigint,p_state text,p_confirm text)
returns uuid language sql security invoker set search_path='' as $$
 select jc_private.manage_removal_v2(p_id,p_period,p_action,p_revision,p_state,p_confirm)
$$;
revoke all on function public.jc_manage_removal_v2(uuid,uuid,text,bigint,text,text),
  jc_private.manage_removal_v2(uuid,uuid,text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.jc_manage_removal_v2(uuid,uuid,text,bigint,text,text),
  jc_private.manage_removal_v2(uuid,uuid,text,bigint,text,text) to authenticated;

create or replace function jc_private.archive_subscription_v2(p_id uuid) returns uuid
language plpgsql security definer set search_path='' as $archive$
declare s jc_private.subscriptions_v2%rowtype; actor uuid:=auth.uid();
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 select * into strict s from jc_private.subscriptions_v2 where id=p_id for update;
 if s.state='archived' then return p_id;end if;
 update jc_private.subscriptions_v2 set archived_from=state,state='archived',period_revision=period_revision+1 where id=p_id;
 insert into jc_private.subscription_events_v2(subscription_id,kind,actor_id) values(p_id,'archived',actor);
 return p_id;
end $archive$;

create or replace function jc_private.renew_manual_v2(p_subscription uuid,p_previous uuid,p_period uuid,p_start date,p_end date)
returns uuid language plpgsql security definer set search_path='' as $$
declare s jc_private.subscriptions_v2%rowtype; p jc_private.subscription_periods_v2%rowtype; prev jc_private.subscription_periods_v2%rowtype; actor uuid:=auth.uid();
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501'; end if;
 if p_period is null or p_previous is null or p_start is null or p_end is null or p_end<=p_start then raise exception 'Invalid renewal'; end if;
 select * into strict s from jc_private.subscriptions_v2 where id=p_subscription for update;
 select * into p from jc_private.subscription_periods_v2 where id=p_period;
 if found then
  if p.subscription_id<>p_subscription or p.previous_period_id is distinct from p_previous or p.starts_on<>p_start or p.ends_on<>p_end then raise exception 'Request already used'; end if;
  return p_period;
 end if;
 select * into strict prev from jc_private.subscription_periods_v2 where id=p_previous and subscription_id=p_subscription;
 if s.state<>'open' or p_start<prev.ends_on or not (prev.activation_state='activated' or (s.source in ('migration','legacy_local') and prev.activation_state='pending' and prev.ends_on<=(now() at time zone 'UTC')::date)) then raise exception 'Invalid renewal'; end if;
 if exists(select 1 from jc_private.subscription_periods_v2 q where q.subscription_id=s.id and q.activation_state<>'cancelled' and q.ends_on>prev.ends_on) then raise exception 'Renew latest period first';end if;
 -- Imported Store periods keep their original order link; a new manual period has none.
 insert into jc_private.subscription_periods_v2(id,subscription_id,previous_period_id,starts_on,ends_on) values(p_period,p_subscription,p_previous,p_start,p_end);
 insert into jc_private.subscription_events_v2(subscription_id,period_id,kind,actor_id) values(p_subscription,p_period,'renewed',actor);
 return p_period;
end $$;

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
  select case when activation_state<>'cancelled' then ends_on end into strict previous_end from jc_private.subscription_periods_v2 where id=new.previous_period_id and subscription_id=new.subscription_id;
  if new.activation_state <> 'cancelled' and new.starts_on < previous_end then raise exception 'Renewal overlaps previous period'; end if;
 end if;
 if new.activation_state <> 'cancelled' and exists(select 1 from jc_private.subscription_periods_v2 p where p.subscription_id=new.subscription_id and p.id<>new.id and p.activation_state<>'cancelled' and p.starts_on<new.ends_on and p.ends_on>new.starts_on) then
  raise exception 'Overlapping subscription periods';
 end if;
 return new;
end $$;

create or replace function jc_private.list_subscriptions_v2(p_query text,p_status text,p_offset integer,p_customer uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d date:=(now() at time zone 'UTC')::date; result jsonb;
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_query is null or length(p_query)>120 or p_offset is null or p_offset<0 or p_offset>100000 or p_status is null or p_status not in ('all','draft','planned','pending_activation','active','due_soon','expired','suspended','cancelled','archived','trash') then raise exception 'Invalid filters';end if;
 with base as (
 select s.id,s.source,case when s.trash_from is null then s.state else 'trash' end as state,
 s.period_revision,s.trash_from,(select count(*) from jc_private.subscription_periods_v2 t where t.subscription_id=s.id and t.trash_from is not null) as trashed_count,s.historical_label,c.id as customer_id,c.name as customer_name,c.phone,
 case when s.trash_from is not null then 'trash' when s.state<>'open' then s.state
 when current_p.id is not null then case when current_p.activation_state='pending' then 'pending_activation' when current_p.ends_on<=d+7 then 'due_soon' else 'active' end
 when next_p.id is not null then 'planned'
 when last_p.id is not null then 'expired' else 'pending_activation' end as status,
 coalesce(current_p.id,next_p.id,last_p.id) as period_id,
 coalesce(current_p.starts_on,next_p.starts_on,last_p.starts_on) as starts_on,
 coalesce(current_p.ends_on,next_p.ends_on,last_p.ends_on) as ends_on,
 coalesce(current_p.activation_state,next_p.activation_state,last_p.activation_state) as activation_state,
 latest.id as latest_period_id,latest.ends_on as latest_ends_on,latest.activation_state as latest_activation_state, lp.product_id as product_id,lp.label as formula_label,lp.price_xof as latest_catalogue_price, displayed_plan.label as displayed_formula_label, displayed_plan.price_xof as catalogue_price
 from jc_private.subscriptions_v2 s join public.jc_customers c on c.id=s.customer_id
 left join lateral(select p.* from jc_private.subscription_periods_v2 p where p.subscription_id=s.id and p.activation_state<>'cancelled' and p.starts_on<=d and p.ends_on>d order by p.starts_on desc,p.id limit 1) current_p on true
 left join lateral(select p.* from jc_private.subscription_periods_v2 p where p.subscription_id=s.id and p.activation_state<>'cancelled' and p.starts_on>d order by p.starts_on,p.id limit 1) next_p on true
 left join lateral(select p.* from jc_private.subscription_periods_v2 p where p.subscription_id=s.id and p.activation_state<>'cancelled' and p.ends_on<=d order by p.ends_on desc,p.id limit 1) last_p on true
 left join lateral(select p.* from jc_private.subscription_periods_v2 p where p.subscription_id=s.id and p.activation_state<>'cancelled' order by p.ends_on desc,p.id limit 1) latest on true
 left join jc_private.plans_v2 lp on lp.id=latest.plan_id
 left join jc_private.plans_v2 displayed_plan on displayed_plan.id=coalesce(current_p.plan_id,next_p.plan_id,last_p.plan_id)
 where (p_customer is null or c.id=p_customer) and (strpos(lower(c.name||' '||c.phone||' '||s.historical_label),lower(trim(p_query)))>0 or trim(p_query)='')
 ), filtered as (select * from base where (p_status='all' and status not in ('archived','trash'))
   or (p_status='trash' and trashed_count>0) or status=p_status or (p_status='active' and status='due_soon')),
 page as (select * from filtered order by ends_on nulls last,id limit 30 offset p_offset)
 select jsonb_build_object('today',d,'count',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(page) order by ends_on nulls last,id) from page),'[]'::jsonb)) into result;
 return result;
end $$;

create or replace function jc_private.subscription_detail_v2(p_subscription uuid,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_subscription is null or p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'Invalid detail';end if;
 select jsonb_build_object(
 'id',s.id,'customer',jsonb_build_object('id',c.id,'name',c.name,'phone',c.phone),
 'label',s.historical_label,'source',s.source,'state',case when s.trash_from is null then s.state else 'trash' end,
 'period_revision',s.period_revision,'trash_from',s.trash_from,
 'live_count',(select count(*) from jc_private.subscription_periods_v2 p where p.subscription_id=s.id and p.activation_state<>'cancelled'),
 'trashed_periods',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'starts_on',p.starts_on,'ends_on',p.ends_on,
   'trash_from',p.trash_from) order by p.starts_on desc,p.id) from jc_private.subscription_periods_v2 p
   where p.subscription_id=s.id and p.trash_from is not null),'[]'::jsonb),
 'note',s.note,'assigned_email',s.assigned_email,
 'count',(select count(*) from jc_private.subscription_periods_v2 p where p.subscription_id=s.id and p.trash_from is null),
 'periods',coalesce((select jsonb_agg(to_jsonb(q) order by (q.activation_state='cancelled'),q.starts_on desc,q.id) from (
 select p.id,p.starts_on,p.ends_on,p.activation_state,p.activated_at,p.previous_period_id,p.agreed_price_xof,z.label as formula_label,z.price_xof as catalogue_price,z.version as formula_version from jc_private.subscription_periods_v2 p left join jc_private.plans_v2 z on z.id=p.plan_id where p.subscription_id=s.id and p.trash_from is null order by (p.activation_state='cancelled'),p.starts_on desc,p.id limit 20 offset p_offset) q),'[]'::jsonb),
 'events',coalesce((select jsonb_agg(to_jsonb(e) order by e.occurred_at desc,e.id) from (
 select id,kind,period_id,occurred_at from jc_private.subscription_events_v2 where subscription_id=s.id order by occurred_at desc,id limit 20) e),'[]'::jsonb),
 'customer_subscription_count',(select count(*) from jc_private.subscriptions_v2 x where x.customer_id=c.id and x.trash_from is null))
 into result from jc_private.subscriptions_v2 s join public.jc_customers c on c.id=s.customer_id where s.id=p_subscription;
 if result is null then raise exception 'Subscription not found';end if;
 return result;
end $$;

create or replace function jc_private.customer_statistics_v2(p_year integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date := (now() at time zone 'UTC')::date;
  result jsonb;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_year is null or p_year < 2000 or p_year > extract(year from today) then
    raise exception 'Invalid statistics year' using errcode='22023';
  end if;
  with months as (
    -- Include December of the preceding year to compare January.
    select value::date as month_start,
      least((value + interval '1 month')::date, today + 1) as cutoff
    from generate_series(make_date(p_year-1,12,1)::timestamp,
      least(make_date(p_year,12,1),date_trunc('month',today)::date)::timestamp,
      interval '1 month') value
  ), periods as (
    select s.customer_id,p.starts_on,p.ends_on,p.previous_period_id,p.activation_state
    from jc_private.subscriptions_v2 s
    join jc_private.subscription_periods_v2 p on p.subscription_id=s.id
    where p.activation_state <> 'cancelled' and p.starts_on <= today
      and s.state <> 'draft' and s.trash_from is null
  ), firsts as (
    select customer_id,min(starts_on) as first_start from periods group by customer_id
  ), monthly as (
    select m.month_start,
      count(distinct p.customer_id) filter(where p.starts_on >= m.month_start) as customers,
      count(distinct p.customer_id) filter(where f.first_start >= m.month_start) as new_customers,
      count(distinct p.customer_id) filter(where p.starts_on >= m.month_start
        and p.previous_period_id is not null) as renewed,
      count(distinct p.customer_id) filter(where p.activation_state='activated') as covered
    from months m
    left join periods p on p.starts_on < m.cutoff and p.ends_on > m.month_start
    left join firsts f on f.customer_id=p.customer_id
    group by m.month_start
  )
  select jsonb_build_object('today',today,'year',p_year,'months',
    coalesce(jsonb_agg(jsonb_build_object(
      'month',to_char(month_start,'YYYY-MM'),'customers',customers,
      'new_customers',new_customers,'renewed',renewed,'covered',covered
    ) order by month_start),'[]'::jsonb))
  into result from monthly;
  return result;
end $$;

-- The end of supplier coverage is exclusive. A future renewal after a gap
-- must not give the impression that access is available during that gap.
alter table jc_private.account_validity_v2
  add column renewed_from date,
  add column coverage_gaps datemultirange not null default '{}',
  add constraint account_interval_v2 check(renewed_from is null or renewed_from<expires_on);

create function jc_private.renew_account_v2(p_id uuid,p_key text,p_old date,p_start date,p_end date)
returns date language plpgsql security definer set search_path='' as $$
declare
  previous jc_private.account_validity_v2%rowtype;
  k text;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_start is null or p_end is null or p_old is null or p_start<date '2000-01-01'
     or p_end>date '2102-12-31' or p_end<=p_start or p_end<=p_old then
    raise exception 'Invalid renewal dates' using errcode='22023';
  end if;
  select jc_private.seat_key_v2(s.assigned_email,svc.product_id,s.historical_label) into k
    from jc_private.subscriptions_v2 s left join jc_private.services_v2 svc on svc.id=s.service_id
    where s.id=p_id and s.state='open' and exists(select 1 from jc_private.subscription_periods_v2 p
      where p.subscription_id=s.id and p.activation_state<>'cancelled' and p.ends_on>(now() at time zone 'UTC')::date)
    for update of s;
  if k is null or k is distinct from p_key then raise exception 'Refresh account' using errcode='40001';end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(k,60));
  select * into previous from jc_private.account_validity_v2 where account_key=k for update;
  if previous.expires_on=p_end and previous.renewed_from=p_start then return p_end; end if;
  if previous.expires_on is distinct from p_old then raise exception 'Refresh validity' using errcode='40001';end if;
  update jc_private.account_validity_v2 set expires_on=p_end,renewed_from=p_start,
    coverage_gaps=(coverage_gaps + datemultirange(daterange(p_old,greatest(p_start,p_old),'[)')))
      - datemultirange(daterange(p_start,p_end,'[)'))
    where account_key=k;
  return p_end;
end $$;

create function public.jc_renew_account_v2(p_id uuid,p_key text,p_old date,p_start date,p_end date)
returns date language sql security invoker set search_path='' as $$
  select jc_private.renew_account_v2(p_id,p_key,p_old,p_start,p_end)
$$;
revoke all on function jc_private.renew_account_v2(uuid,text,date,date,date),
  public.jc_renew_account_v2(uuid,text,date,date,date) from public,anon,authenticated;
grant execute on function jc_private.renew_account_v2(uuid,text,date,date,date),
  public.jc_renew_account_v2(uuid,text,date,date,date) to authenticated;

create function jc_private.coverage_breaks_v2(gaps datemultirange)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('start',lower(g),'end',upper(g)) order by lower(g)),'[]'::jsonb)
    from unnest(gaps) g where upper(g)>(now() at time zone 'UTC')::date
$$;
revoke all on function jc_private.coverage_breaks_v2(datemultirange) from public,anon,authenticated;

create or replace function jc_private.set_account_expiry_v2(p_id uuid,p_key text,p_old date,p_expiry date)
returns date language plpgsql security definer set search_path='' as $$
declare
  k text;
  previous date;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_expiry is not null and p_expiry not between date '2000-01-01' and date '2102-12-31' then
    raise exception 'Unsupported date' using errcode='22023';
  end if;
  select jc_private.seat_key_v2(s.assigned_email,svc.product_id,s.historical_label) into k
    from jc_private.subscriptions_v2 s left join jc_private.services_v2 svc on svc.id=s.service_id
    where s.id=p_id and s.state='open' and exists (
      select 1 from jc_private.subscription_periods_v2 p where p.subscription_id=s.id
        and p.activation_state<>'cancelled' and p.ends_on>(now() at time zone 'UTC')::date
    ) for update of s;
  if k is null or k is distinct from p_key then
    raise exception 'Refresh account' using errcode='40001';
  end if;
  -- Serialize even the very first save made from two different membership rows.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(k,60));
  select expires_on into previous from jc_private.account_validity_v2 where account_key=k;
  if previous is not distinct from p_expiry then return previous; end if;
  if previous is distinct from p_old then raise exception 'Refresh validity' using errcode='40001'; end if;
  if p_expiry is null then
    delete from jc_private.account_validity_v2 where account_key=k;
  else
    insert into jc_private.account_validity_v2(account_key,expires_on) values(k,p_expiry)
      on conflict(account_key) do update set expires_on=excluded.expires_on,
        renewed_from=case when account_validity_v2.renewed_from<excluded.expires_on then account_validity_v2.renewed_from end,
        coverage_gaps=account_validity_v2.coverage_gaps * datemultirange(daterange(null,excluded.expires_on,'[)'));
  end if;
  return p_expiry;
end $$;

create function jc_private.account_coverage_v2(p_id uuid,p_email text,p_product text,p_label text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  k text;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_id is not null then
    select jc_private.seat_key_v2(coalesce(p_email,s.assigned_email),svc.product_id,s.historical_label)
      into k from jc_private.subscriptions_v2 s
      left join jc_private.services_v2 svc on svc.id=s.service_id
      where s.id=p_id and s.state in ('open','suspended');
  else
    k:=jc_private.seat_key_v2(p_email,p_product,p_label);
  end if;
  return (select jsonb_build_object('expires_on',expires_on,'gaps',jc_private.coverage_breaks_v2(coverage_gaps)) from jc_private.account_validity_v2 where account_key=k);
end $$;

create function public.jc_account_coverage_v2(p_id uuid,p_email text,p_product text,p_label text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jc_private.account_coverage_v2(p_id,p_email,p_product,p_label)
$$;
revoke all on function jc_private.account_coverage_v2(uuid,text,text,text),
  public.jc_account_coverage_v2(uuid,text,text,text) from public,anon,authenticated;
grant execute on function jc_private.account_coverage_v2(uuid,text,text,text),
  public.jc_account_coverage_v2(uuid,text,text,text) to authenticated;

create or replace function jc_private.subscription_tracking_v2(p_view text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  page jsonb;
  items jsonb;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_view is null or p_view not in ('accounts','followups','calendar') then
    raise exception 'Invalid view' using errcode='22023';
  end if;
  page:=jc_private.list_subscriptions_v2('','all',p_offset,null);
  select coalesce(jsonb_agg(
    r.item || jsonb_build_object(
      'latest_period_id',last_live.id,'latest_starts_on',last_live.starts_on,
      'latest_ends_on',last_live.ends_on,'latest_activation_state',last_live.activation_state,
      'formula_label',plan.label,'latest_catalogue_price',plan.price_xof,
      'product_id',svc.product_id
    ) || case
      when p_view='accounts' and r.item->>'status' in ('active','due_soon','pending_activation','planned')
        then jsonb_build_object('assigned_email',s.assigned_email,'note',s.note,
          'account_key',k.account_key,'capacity',cap.capacity,'supplier_expires_on',v.expires_on,
          'supplier_renewed_from',v.renewed_from,'supplier_gaps',jc_private.coverage_breaks_v2(v.coverage_gaps),
          'supplier_gap',case when v.coverage_gaps is null or isempty(v.coverage_gaps) then false else exists(
             select 1 from jc_private.subscription_periods_v2 ap where ap.subscription_id=s.id
               and ap.activation_state<>'cancelled' and ap.ends_on>(page->>'today')::date
               and v.coverage_gaps && (daterange(ap.starts_on,ap.ends_on,'[)') * daterange((page->>'today')::date,null,'[)'))
          ) end)
      when p_view='followups' then jsonb_build_object('handled_today',contact.period_id is not null)
      else '{}'::jsonb end order by r.ord
    ),'[]'::jsonb) into items
  from jsonb_array_elements(page->'rows') with ordinality r(item,ord)
  join jc_private.subscriptions_v2 s on s.id=(r.item->>'id')::uuid
  left join jc_private.services_v2 svc on svc.id=s.service_id
  left join lateral (
    select p.* from jc_private.subscription_periods_v2 p where p.subscription_id=s.id
      and p.activation_state<>'cancelled' order by p.ends_on desc,p.id limit 1
  ) last_live on true
  left join jc_private.plans_v2 plan on plan.id=last_live.plan_id
  cross join lateral (select jc_private.seat_key_v2(s.assigned_email,svc.product_id,s.historical_label) account_key) k
  left join jc_private.account_capacities_v2 cap on p_view='accounts' and cap.account_key=k.account_key
  left join jc_private.account_validity_v2 v on p_view='accounts' and v.account_key=k.account_key
  left join jc_private.contact_days_v2 contact on p_view='followups'
    and contact.period_id=(r.item->>'period_id')::uuid and contact.contact_day=(page->>'today')::date;
  return jsonb_set(page,'{rows}',items);
end $$;

notify pgrst, 'reload schema';
