-- Gross sales attributed to immutable checkout snapshots, not the current campaign rate.
-- Refunds are order-level and cannot always be attributed to a particular promotional line.
create function public.jc_promotion_stats_v33(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare answer jsonb;
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if not exists(select 1 from jc_private.promotions_v33 where id=p_id) then raise exception 'Promotion not found';end if;
 with matched as materialized (
 select r.id request_id,r.order_id,x, o.status,
   exists(select 1 from public.jc_payments p where p.order_id=o.id and p.verified_by is not null) as paid
 from jc_private.direct_requests r cross join lateral jsonb_array_elements(r.items) x
 left join public.jc_orders o on o.id=r.order_id
 where x->>'promotion_id'=p_id::text
 ), sales as materialized (
 select m.order_id,i.id,i.quantity,i.line_total::bigint as revenue,
  ((m.x->>'regular_unit_price')::bigint-i.unit_price)*i.quantity as savings,
  case when m.status='fulfilled' then jc_private.jc_supplier_cost_report(i.id) else null end as cost_report
 from matched m join public.jc_order_items i on i.order_id=m.order_id and i.product_id=m.x->>'product_id' and i.duration=m.x->>'duration'
 where m.status in ('confirmed','fulfilled') and m.paid
 ), totals as (
 select count(distinct order_id) as orders,count(*) as lines,coalesce(sum(quantity),0) as units,coalesce(sum(revenue),0) as revenue,coalesce(sum(savings),0) as savings,
 count(*) filter(where (cost_report->>'complete')::boolean) as covered,
 coalesce(sum(revenue) filter(where (cost_report->>'complete')::boolean),0) as covered_revenue,
 coalesce(sum((cost_report->>'allocatedCost')::bigint) filter(where (cost_report->>'complete')::boolean),0) as covered_cost
 from sales)
 select jsonb_build_object('promotionId',p_id,'basis','verified_gross_before_refunds','requests',(select count(distinct request_id) from matched),'orders',t.orders,'lines',t.lines,'units',t.units,'revenue',t.revenue,'savings',t.savings,'coveredLines',t.covered,'coveredRevenue',t.covered_revenue,'coveredCost',t.covered_cost,'coveredMargin',case when t.covered>0 then t.covered_revenue-t.covered_cost end,'grossMargin',case when t.lines>0 and t.lines=t.covered then t.covered_revenue-t.covered_cost end)
 into answer from totals t;
 return answer;
end $$;
revoke all on function public.jc_promotion_stats_v33(uuid) from public,anon,authenticated;
grant execute on function public.jc_promotion_stats_v33(uuid) to authenticated;
