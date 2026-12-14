-- Unpaid requests without proof may be purged seven days after expiry.
-- Use only complete recent cohorts. Never join customer identities to visitor data.
begin;
create function jc_private.store_conversions(p_days integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date := (now() at time zone 'Africa/Ouagadougou')::date;
  first_day date;
  result jsonb;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_days is null or p_days not in (1,7) then raise exception 'Invalid window'; end if;
  first_day := today - (p_days-1);
  with cohort as (
    select r.id, r.order_id, o.status,
      exists(select 1 from jc_private.direct_proofs p where p.request_id=r.id) as has_proof,
      coalesce(o.paid and r.amount=o.total,false) as paid
    from jc_private.direct_requests r
    left join jc_private.order_settlements o on o.id=r.order_id
    where r.created_at >= (first_day::timestamp at time zone 'Africa/Ouagadougou')
      and r.created_at <= now()
  ), recurring as (
    select i.id, i.quantity, c.status
    from cohort c join public.jc_order_items i on i.order_id=c.order_id
    where c.paid and i.months>0
  ), activated as (
    -- Activations are historical milestones, not a count of current access.
    -- A migrated unit can exist in both registers. Count it only once.
    select p.order_item_id, p.unit_number
    from jc_private.subscription_periods_v2 p join recurring i on i.id=p.order_item_id
    where i.status='fulfilled' and p.activated_at<=now() and p.starts_on<=today
    union
    select l.order_item_id, l.unit_number
    from public.jc_subscriptions l join recurring i on i.id=l.order_item_id
    where i.status='fulfilled' and l.starts_on<=today
  )
  select jsonb_build_object(
    'from_day',first_day,'to_day',today,
    'requests',count(*),'proofs',count(*) filter(where has_proof),
    'paid',count(*) filter(where paid),
    'subscriptions',(select coalesce(sum(quantity),0) from recurring),
    'activated',(select count(*) from activated)
  ) into result from cohort;
  return result;
end $$;

create function public.jc_store_conversions(p_days integer)
returns jsonb language sql stable security invoker set search_path=''
as $$ select jc_private.store_conversions(p_days) $$;
revoke all on function jc_private.store_conversions(integer),public.jc_store_conversions(integer)
  from public,anon,authenticated;
grant execute on function jc_private.store_conversions(integer),public.jc_store_conversions(integer)
  to authenticated;
commit;
