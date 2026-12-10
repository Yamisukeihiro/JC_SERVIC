-- Candidate: logical removal only; preserve ledger and historical periods.
alter table public.jc_customers add column archived_at timestamptz;
create function jc_private.guard_archived_customer_v2() returns trigger
language plpgsql security invoker set search_path='' as $guard$
declare stamp timestamptz;
begin
 select archived_at into strict stamp from public.jc_customers where id=new.customer_id for key share;
 if stamp is not null then raise exception 'Archived customer';end if;
 return new;
end $guard$;
revoke all on function jc_private.guard_archived_customer_v2() from public,anon,authenticated;
create trigger guard_archived_customer_v2 before insert or update of customer_id on jc_private.subscriptions_v2
for each row execute function jc_private.guard_archived_customer_v2();

create function jc_private.archive_subscription_v2(p_id uuid) returns uuid
language plpgsql security definer set search_path='' as $archive$
declare s jc_private.subscriptions_v2%rowtype; actor uuid:=auth.uid();
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 select * into strict s from jc_private.subscriptions_v2 where id=p_id for update;
 if s.state='archived' then return p_id;end if;
 update jc_private.subscriptions_v2 set state='archived' where id=p_id;
 insert into jc_private.subscription_events_v2(subscription_id,kind,actor_id) values(p_id,'archived',actor);
 return p_id;
end $archive$;
revoke all on function jc_private.archive_subscription_v2(uuid) from public,anon,authenticated;
grant execute on function jc_private.archive_subscription_v2(uuid) to authenticated;
create function public.jc_archive_subscription_v2(p_id uuid) returns uuid language sql security invoker set search_path='' as $$select jc_private.archive_subscription_v2(p_id)$$;
revoke all on function public.jc_archive_subscription_v2(uuid) from public,anon,authenticated;
grant execute on function public.jc_archive_subscription_v2(uuid) to authenticated;

create function jc_private.archive_customer_v2(p_id uuid) returns uuid
language plpgsql security definer set search_path='' as $archive$
declare c public.jc_customers%rowtype; actor uuid:=auth.uid();
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 select * into strict c from public.jc_customers where id=p_id for update;
 if c.archived_at is not null then return p_id;end if;
 if exists(select 1 from jc_private.subscriptions_v2 where customer_id=p_id and state<>'archived') then raise exception 'Archive subscriptions first';end if;
 if exists(select 1 from public.jc_orders where customer_id=p_id) then raise exception 'Store history prevents customer archive';end if;
 update public.jc_customers set archived_at=now() where id=p_id;
 insert into public.jc_audit(actor,action,entity_id) values(actor,'customer.archived',p_id);
 return p_id;
end $archive$;
revoke all on function jc_private.archive_customer_v2(uuid) from public,anon,authenticated;
grant execute on function jc_private.archive_customer_v2(uuid) to authenticated;
create function public.jc_archive_customer_v2(p_id uuid) returns uuid language sql security invoker set search_path='' as $$select jc_private.archive_customer_v2(p_id)$$;
revoke all on function public.jc_archive_customer_v2(uuid) from public,anon,authenticated;
grant execute on function public.jc_archive_customer_v2(uuid) to authenticated;

create function jc_private.restore_customer_v2(p_id uuid) returns uuid
language plpgsql security definer set search_path='' as $restore$
declare c public.jc_customers%rowtype; actor uuid:=auth.uid();
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 select * into strict c from public.jc_customers where id=p_id for update;
 if c.archived_at is null then return p_id;end if;
 update public.jc_customers set archived_at=null where id=p_id;
 insert into public.jc_audit(actor,action,entity_id) values(actor,'customer.restored',p_id);
 return p_id;
end $restore$;
revoke all on function jc_private.restore_customer_v2(uuid) from public,anon,authenticated;
grant execute on function jc_private.restore_customer_v2(uuid) to authenticated;
create function public.jc_restore_customer_v2(p_id uuid) returns uuid language sql security invoker set search_path='' as $$select jc_private.restore_customer_v2(p_id)$$;
revoke all on function public.jc_restore_customer_v2(uuid) from public,anon,authenticated;
grant execute on function public.jc_restore_customer_v2(uuid) to authenticated;

create or replace function jc_private.list_subscriptions_v2(p_query text,p_status text,p_offset integer,p_customer uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d date:=(now() at time zone 'UTC')::date; result jsonb;
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_query is null or length(p_query)>120 or p_offset is null or p_offset<0 or p_offset>100000 or p_status is null or p_status not in ('all','draft','planned','pending_activation','active','due_soon','expired','suspended','cancelled','archived') then raise exception 'Invalid filters';end if;
 with base as (
 select s.id,s.source,s.state,s.historical_label,c.id as customer_id,c.name as customer_name,c.phone,
 case when s.state<>'open' then s.state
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
 left join lateral(select p.* from jc_private.subscription_periods_v2 p where p.subscription_id=s.id order by p.ends_on desc,p.id limit 1) latest on true
 left join jc_private.plans_v2 lp on lp.id=latest.plan_id
 left join jc_private.plans_v2 displayed_plan on displayed_plan.id=coalesce(current_p.plan_id,next_p.plan_id,last_p.plan_id)
 where (p_customer is null or c.id=p_customer) and (strpos(lower(c.name||' '||c.phone||' '||s.historical_label),lower(trim(p_query)))>0 or trim(p_query)='')
 ), filtered as (select * from base where (p_status='all' and status<>'archived') or status=p_status or (p_status='active' and status='due_soon')),
 page as (select * from filtered order by ends_on nulls last,id limit 30 offset p_offset)
 select jsonb_build_object('today',d,'count',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(page) order by ends_on nulls last,id) from page),'[]'::jsonb)) into result;
 return result;
end $$;

create or replace function public.jc_find_customers_v2(p_query text)
returns table(id uuid,name text,phone text) language plpgsql stable security invoker set search_path='' as $search$
begin
 if auth.uid() is null or public.jc_my_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_query is null or length(p_query)>100 then raise exception 'Invalid customer search';end if;
 return query select c.id,c.name,c.phone from public.jc_customers c
 where c.archived_at is null and (trim(p_query)='' or strpos(lower(c.name),lower(trim(p_query)))>0 or strpos(c.phone,trim(p_query))>0)
 order by c.name,c.id limit 50;
end $search$;

create or replace function jc_private.dashboard_v2()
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
 where s.state<>'archived'
 ), counts as (
 select count(*) as total,count(distinct customer_id) as customers,count(*) filter(where status in ('active','due_soon')) as active,
 count(*) filter(where status='due_soon') as due_soon,count(*) filter(where status='expired') as expired,
 count(*) filter(where status='pending_activation') as pending_activation,count(*) filter(where status='planned') as planned,
 count(*) filter(where status in ('draft','suspended','cancelled')) as other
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

