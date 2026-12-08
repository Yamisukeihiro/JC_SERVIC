-- Read-only work queue proposal. No scheduled job, message sending or mutation.
create function jc_private.jc_automation_queue(p_kind text,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare d date:=(now() at time zone 'UTC')::date; answer jsonb;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'') not in ('owner','operator') then raise exception 'Access denied' using errcode='42501';end if;
 if p_kind is null or p_kind not in ('pending','balance','delivery','renewal') or p_offset is null or p_offset<0 then raise exception 'Invalid queue';end if;
 with orders as materialized (
  select o.id,o.status,o.total,o.created_at,c.name,c.phone,coalesce((select sum(p.amount) from public.jc_payments p where p.order_id=o.id),0) as paid
  from public.jc_orders o join public.jc_customers c on c.id=o.customer_id
  where p_kind<>'renewal' and o.status in ('pending','confirmed')
 ), rows as (
  select o.id,(o.created_at at time zone 'UTC')::date as day,jsonb_build_object('id',o.id,'orderId',o.id,'customerName',o.name,'phone',o.phone,'day',(o.created_at at time zone 'UTC')::date,'total',o.total,'balance',o.total-o.paid,'subscriptionId',null,'productName',null,'duration',null) as value
  from orders o where (p_kind='pending' and o.status='pending' and o.paid=0) or (p_kind='balance' and o.status='confirmed' and o.paid>=0 and o.paid<o.total) or (p_kind='delivery' and o.status='confirmed' and o.paid=o.total)
  union all
  select s.id,s.expires_on,jsonb_build_object('id',s.id,'orderId',o.id,'customerName',c.name,'phone',c.phone,'day',s.expires_on,'total',null,'balance',null,'subscriptionId',s.id,'productName',i.product_name,'duration',i.duration)
  from public.jc_subscriptions s join public.jc_order_items i on i.id=s.order_item_id join public.jc_orders o on o.id=i.order_id join public.jc_customers c on c.id=o.customer_id
  where p_kind='renewal' and s.starts_on<=d and s.expires_on between d-30 and d+7 and o.status='fulfilled'
   and not exists(select 1 from jc_private.renewal_orders r join public.jc_orders ro on ro.id=r.order_id where r.subscription_id=s.id and ro.status<>'cancelled')
 ), page as (
  select * from rows order by day,id offset p_offset limit 30
 )
 select jsonb_build_object('kind',p_kind,'today',d,'offset',p_offset,'count',(select count(*) from rows),'rows',coalesce((select jsonb_agg(value order by day,id) from page),'[]'::jsonb)) into answer;
 return answer;
end $$;
revoke all on function jc_private.jc_automation_queue(text,integer) from public,anon,authenticated;
grant execute on function jc_private.jc_automation_queue(text,integer) to authenticated;
create function public.jc_automation_queue(p_kind text,p_offset integer) returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.jc_automation_queue(p_kind,p_offset)$$;
revoke all on function public.jc_automation_queue(text,integer) from public,anon,authenticated;
grant execute on function public.jc_automation_queue(text,integer) to authenticated;
