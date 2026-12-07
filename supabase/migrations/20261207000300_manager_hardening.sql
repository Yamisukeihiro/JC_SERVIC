-- Private privileged functions; public wrappers run as caller. MFA is mandatory.
begin;
alter table jc_private.staff enable row level security;
create or replace function jc_private.staff_role() returns text language sql stable security definer set search_path='' as $$
 select role from jc_private.staff where user_id=auth.uid() and enabled and (auth.jwt()->>'aal')='aal2'
$$;
revoke all on function jc_private.staff_role() from public, anon, authenticated;
grant execute on function jc_private.staff_role() to authenticated;
alter function public.jc_create_customer(text,text) set schema jc_private;
revoke all on function jc_private.jc_create_customer(text,text) from public,anon,authenticated;
grant execute on function jc_private.jc_create_customer(text,text) to authenticated;
create function public.jc_create_customer(p_name text,p_phone text) returns uuid language sql security invoker set search_path='' as $$ select jc_private.jc_create_customer(p_name,p_phone) $$;
revoke all on function public.jc_create_customer(text,text) from public,anon,authenticated;
grant execute on function public.jc_create_customer(text,text) to authenticated;
alter function public.jc_create_order(uuid,jsonb) set schema jc_private;
revoke all on function jc_private.jc_create_order(uuid,jsonb) from public,anon,authenticated;
grant execute on function jc_private.jc_create_order(uuid,jsonb) to authenticated;
create function public.jc_create_order(p_customer uuid,p_items jsonb) returns uuid language sql security invoker set search_path='' as $$ select jc_private.jc_create_order(p_customer,p_items) $$;
revoke all on function public.jc_create_order(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.jc_create_order(uuid,jsonb) to authenticated;
alter function public.jc_set_order_status(uuid,text) set schema jc_private;
revoke all on function jc_private.jc_set_order_status(uuid,text) from public,anon,authenticated;
grant execute on function jc_private.jc_set_order_status(uuid,text) to authenticated;
create function public.jc_set_order_status(p_order uuid,p_status text) returns void language sql security invoker set search_path='' as $$ select jc_private.jc_set_order_status(p_order,p_status) $$;
revoke all on function public.jc_set_order_status(uuid,text) from public,anon,authenticated;
grant execute on function public.jc_set_order_status(uuid,text) to authenticated;
alter function public.jc_record_payment(uuid,int,text,text) set schema jc_private;
revoke all on function jc_private.jc_record_payment(uuid,int,text,text) from public,anon,authenticated;
grant execute on function jc_private.jc_record_payment(uuid,int,text,text) to authenticated;
create function public.jc_record_payment(p_order uuid,p_amount int,p_method text,p_reference text) returns uuid language sql security invoker set search_path='' as $$ select jc_private.jc_record_payment(p_order,p_amount,p_method,p_reference) $$;
revoke all on function public.jc_record_payment(uuid,int,text,text) from public,anon,authenticated;
grant execute on function public.jc_record_payment(uuid,int,text,text) to authenticated;
alter function public.jc_activate_subscription(uuid,int,date) set schema jc_private;
revoke all on function jc_private.jc_activate_subscription(uuid,int,date) from public,anon,authenticated;
grant execute on function jc_private.jc_activate_subscription(uuid,int,date) to authenticated;
create function public.jc_activate_subscription(p_item uuid,p_unit int,p_start date) returns uuid language sql security invoker set search_path='' as $$ select jc_private.jc_activate_subscription(p_item,p_unit,p_start) $$;
revoke all on function public.jc_activate_subscription(uuid,int,date) from public,anon,authenticated;
grant execute on function public.jc_activate_subscription(uuid,int,date) to authenticated;
-- One consistent aggregate query, no unbounded client pagination or customer PII.
create function public.jc_dashboard() returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; d date := (now() at time zone 'UTC')::date;
begin
 if coalesce(jc_private.staff_role(),'') not in ('owner','operator') then raise exception 'Access denied' using errcode='42501'; end if;
 with paid as (select order_id,sum(amount) amount from public.jc_payments group by order_id)
 select jsonb_build_object(
 'today',d,'role',jc_private.staff_role(),
 'receivedThisMonth',(select coalesce(sum(amount),0) from public.jc_payments where verified_at >= (date_trunc('month',now() at time zone 'UTC') at time zone 'UTC') and verified_at<=now()),
 'receivedAllTime',(select coalesce(sum(amount),0) from public.jc_payments where verified_at<=now()),
 'pendingCount',(select count(*) from public.jc_orders where status in ('pending','confirmed')),
 'outstandingConfirmed',(select coalesce(sum(o.total-coalesce(p.amount,0)),0) from public.jc_orders o left join paid p on p.order_id=o.id where o.status='confirmed'),
 'customerCount',(select count(*) from public.jc_customers),
 'activeSubscriptions',(select count(*) from public.jc_subscriptions where starts_on<=d and expires_on>d),
 'dueWithin7Days',(select count(*) from public.jc_subscriptions where starts_on<=d and expires_on>d and expires_on<=d+7),
 'expiredCount',(select count(*) from public.jc_subscriptions where expires_on<=d)
 ) into result;
 return result;
end $$;
revoke all on function public.jc_dashboard() from public,anon,authenticated;
grant execute on function public.jc_dashboard() to authenticated;
commit;
