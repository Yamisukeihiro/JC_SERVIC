-- Validated private finance module.
-- Supplier expense allocation revisions and explicit completeness attestations.
create table jc_private.supplier_cost_revisions (
 id uuid primary key,
 expense_id uuid not null references jc_private.expenses(id),
 item_id uuid not null references public.jc_order_items(id),
 revision integer not null check(revision>0),
 amount integer not null check(amount>=0),
 reason text not null check(length(trim(reason)) between 3 and 200),
 actor uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 unique(expense_id,item_id,revision)
);
create index supplier_cost_item_idx on jc_private.supplier_cost_revisions(item_id);
create index supplier_cost_expense_idx on jc_private.supplier_cost_revisions(expense_id);
alter table jc_private.supplier_cost_revisions enable row level security;
revoke all on jc_private.supplier_cost_revisions from public,anon,authenticated;
create table jc_private.supplier_cost_attestations (
 id uuid primary key,
 sequence bigint generated always as identity unique,
 item_id uuid not null references public.jc_order_items(id),
 evidence jsonb not null,
 reason text not null check(length(trim(reason)) between 3 and 200),
 actor uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
create index supplier_cost_attestation_item_idx on jc_private.supplier_cost_attestations(item_id,sequence desc);
alter table jc_private.supplier_cost_attestations enable row level security;
revoke all on jc_private.supplier_cost_attestations from public,anon,authenticated;

create function jc_private.jc_allocate_supplier_cost(p_request uuid,p_expense uuid,p_item uuid,p_expected_revision integer,p_amount integer,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=auth.uid(); e jc_private.expenses%rowtype; previous jc_private.supplier_cost_revisions%rowtype; used bigint; actual_revision integer; order_status text;
begin
 if actor_id is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if p_request is null or p_expense is null or p_item is null or p_expected_revision is null or p_expected_revision<0 or p_amount is null or p_amount<0 or p_reason is null or length(trim(p_reason)) not between 3 and 200 then raise exception 'Invalid allocation';end if;
 perform pg_advisory_xact_lock(hashtextextended('jc-cost:'||p_request::text,0));
 select * into previous from jc_private.supplier_cost_revisions where id=p_request;
 if found then
  if previous.actor=actor_id and previous.expense_id=p_expense and previous.item_id=p_item and previous.revision-1=p_expected_revision and previous.amount=p_amount and previous.reason=trim(p_reason) then return previous.id;end if;
  raise exception 'Request already used';
 end if;
 -- Same expense lock as expense neutralization; serializes competing allocations.
 select * into e from jc_private.expenses where id=p_expense for update;
 if not found or e.category<>'supplier' then raise exception 'Invalid supplier expense';end if;
 select o.status into order_status from public.jc_order_items i join public.jc_orders o on o.id=i.order_id where i.id=p_item for update of i;
 if not found or order_status<>'fulfilled' then raise exception 'Only fulfilled items';end if;
 if p_amount>0 and exists(select 1 from jc_private.expense_voids where expense_id=p_expense) then raise exception 'Expense neutralized';end if;
 select * into previous from jc_private.supplier_cost_revisions where expense_id=p_expense and item_id=p_item order by revision desc limit 1;
 actual_revision:=coalesce(previous.revision,0);
 if actual_revision<>p_expected_revision then raise exception 'Allocation conflict' using errcode='40001';end if;
 if p_amount=coalesce(previous.amount,0) then raise exception 'No allocation change';end if;
 select coalesce(sum(t.amount),0) into used from (
  select distinct on(item_id) amount from jc_private.supplier_cost_revisions where expense_id=p_expense and item_id<>p_item order by item_id,revision desc
 ) t;
 if used+p_amount>e.amount then raise exception 'Expense allocation exceeds paid amount';end if;
 insert into jc_private.supplier_cost_revisions(id,expense_id,item_id,revision,amount,reason,actor) values(p_request,p_expense,p_item,actual_revision+1,p_amount,trim(p_reason),actor_id);
 insert into public.jc_audit(actor,action,entity_id) values(actor_id,'finance.cost_allocated',p_request);
 return p_request;
end $$;

-- Private, non-callable helper. Canonical evidence includes every latest revision,
-- including zeroed allocations, and whether the source expense was neutralized.
create function jc_private.supplier_cost_evidence(p_item uuid) returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('expenseId',r.expense_id,'revision',r.revision,'allocationId',r.id,'amount',r.amount,'expenseVoided',v.expense_id is not null) order by r.expense_id),'[]'::jsonb)
 from (select distinct on(expense_id) id,expense_id,revision,amount from jc_private.supplier_cost_revisions where item_id=p_item order by expense_id,revision desc) r
 left join jc_private.expense_voids v on v.expense_id=r.expense_id
$$;
revoke all on function jc_private.supplier_cost_evidence(uuid) from public,anon,authenticated;

create function jc_private.jc_supplier_cost_report(p_item uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare item record; evidence jsonb; prior jsonb; cost bigint; invalid_count bigint; complete boolean;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 select i.id,i.product_name,i.duration,i.quantity,i.line_total,o.status into item from public.jc_order_items i join public.jc_orders o on o.id=i.order_id where i.id=p_item;
 if not found or item.status<>'fulfilled' then raise exception 'Only fulfilled items';end if;
 evidence:=jc_private.supplier_cost_evidence(p_item);
 select coalesce(sum((r->>'amount')::bigint) filter(where not (r->>'expenseVoided')::boolean),0),count(*) filter(where (r->>'expenseVoided')::boolean and (r->>'amount')::bigint>0) into cost,invalid_count from jsonb_array_elements(evidence) r;
 select a.evidence into prior from jc_private.supplier_cost_attestations a where a.item_id=p_item order by a.sequence desc limit 1;
 complete:=coalesce(prior=evidence,false) and cost>0 and invalid_count=0;
 return jsonb_build_object('itemId',item.id,'productName',item.product_name,'duration',item.duration,'quantity',item.quantity,'revenue',item.line_total,'allocatedCost',cost,'invalidAllocations',invalid_count,'complete',complete,'grossMargin',case when complete then item.line_total::bigint-cost else null end,'evidence',evidence);
end $$;

create function jc_private.jc_confirm_supplier_cost(p_request uuid,p_item uuid,p_expected jsonb,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=auth.uid(); prior jc_private.supplier_cost_attestations%rowtype; report jsonb;
begin
 if actor_id is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if p_request is null or p_item is null or p_expected is null or jsonb_typeof(p_expected)<>'array' or p_reason is null or length(trim(p_reason)) not between 3 and 200 then raise exception 'Invalid confirmation';end if;
 perform pg_advisory_xact_lock(hashtextextended('jc-cost-confirm:'||p_request::text,0));
 select * into prior from jc_private.supplier_cost_attestations where id=p_request;
 if found then
  if prior.actor=actor_id and prior.item_id=p_item and prior.evidence=p_expected and prior.reason=trim(p_reason) then return prior.id;end if;
  raise exception 'Request already used';
 end if;
 -- No expense lock here: avoid reversing the allocation lock order.
 -- A later expense correction changes evidence and invalidates completeness.
 perform 1 from public.jc_order_items where id=p_item for update;
 report:=jc_private.jc_supplier_cost_report(p_item);
 if report->'evidence' is distinct from p_expected then raise exception 'Cost evidence changed' using errcode='40001';end if;
 if (report->>'allocatedCost')::bigint<=0 or (report->>'invalidAllocations')::bigint<>0 then raise exception 'Costs missing or neutralized';end if;
 insert into jc_private.supplier_cost_attestations(id,item_id,evidence,reason,actor) values(p_request,p_item,p_expected,trim(p_reason),actor_id);
 insert into public.jc_audit(actor,action,entity_id) values(actor_id,'finance.cost_confirmed',p_request);
 return p_request;
end $$;

revoke all on function jc_private.jc_allocate_supplier_cost(uuid,uuid,uuid,integer,integer,text),jc_private.jc_supplier_cost_report(uuid),jc_private.jc_confirm_supplier_cost(uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function jc_private.jc_allocate_supplier_cost(uuid,uuid,uuid,integer,integer,text),jc_private.jc_supplier_cost_report(uuid),jc_private.jc_confirm_supplier_cost(uuid,uuid,jsonb,text) to authenticated;
create function public.jc_allocate_supplier_cost(p_request uuid,p_expense uuid,p_item uuid,p_expected_revision integer,p_amount integer,p_reason text) returns uuid language sql security invoker set search_path='' as $$select jc_private.jc_allocate_supplier_cost(p_request,p_expense,p_item,p_expected_revision,p_amount,p_reason)$$;
create function public.jc_supplier_cost_report(p_item uuid) returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.jc_supplier_cost_report(p_item)$$;
create function public.jc_confirm_supplier_cost(p_request uuid,p_item uuid,p_expected jsonb,p_reason text) returns uuid language sql security invoker set search_path='' as $$select jc_private.jc_confirm_supplier_cost(p_request,p_item,p_expected,p_reason)$$;
revoke all on function public.jc_allocate_supplier_cost(uuid,uuid,uuid,integer,integer,text),public.jc_supplier_cost_report(uuid),public.jc_confirm_supplier_cost(uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.jc_allocate_supplier_cost(uuid,uuid,uuid,integer,integer,text),public.jc_supplier_cost_report(uuid),public.jc_confirm_supplier_cost(uuid,uuid,jsonb,text) to authenticated;

-- Cohort by order creation date UTC, fulfilled at query time; not cash accounting.
-- Single stable read, capped before expensive per-item evidence checks.
create function jc_private.jc_profitability_report(p_from date,p_to date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare answer jsonb; n bigint;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if p_from is null or p_to is null or p_from<'2000-01-01'::date or p_to<p_from or p_to-p_from>365 or p_to>(now() at time zone 'UTC')::date then raise exception 'Invalid finance period';end if;
 select count(*) into n from (select i.id from public.jc_order_items i join public.jc_orders o on o.id=i.order_id where o.status='fulfilled' and o.created_at>=p_from::timestamp at time zone 'UTC' and o.created_at<(p_to+1)::timestamp at time zone 'UTC' limit 3001) bounded;
 if n>3000 then raise exception 'Too many sale lines; narrow period';end if;
 with sale_lines as materialized (
  select i.id,i.product_id,i.product_name,i.line_total,jc_private.jc_supplier_cost_report(i.id) as report
  from public.jc_order_items i join public.jc_orders o on o.id=i.order_id
  where o.status='fulfilled' and o.created_at>=p_from::timestamp at time zone 'UTC' and o.created_at<(p_to+1)::timestamp at time zone 'UTC'
 ), grouped as (
  select product_id,min(product_name) as product_name,count(*) as lines,
   count(*) filter(where (report->>'complete')::boolean) as covered_lines,
   sum(line_total::bigint) as revenue,
   coalesce(sum(line_total::bigint) filter(where (report->>'complete')::boolean),0) as covered_revenue,
   coalesce(sum((report->>'allocatedCost')::bigint) filter(where (report->>'complete')::boolean),0) as covered_cost
  from sale_lines group by product_id
 ), totals as (
  select coalesce(sum(lines),0) as lines,coalesce(sum(covered_lines),0) as covered_lines,coalesce(sum(revenue),0) as revenue,coalesce(sum(covered_revenue),0) as covered_revenue,coalesce(sum(covered_cost),0) as covered_cost from grouped
 )
 select jsonb_build_object('from',p_from,'to',p_to,'basis','created_utc_fulfilled_now','currency','XOF','lines',t.lines,'coveredLines',t.covered_lines,'revenue',t.revenue,'coveredRevenue',t.covered_revenue,'coveredCost',t.covered_cost,'coveredMargin',case when t.covered_lines>0 then t.covered_revenue-t.covered_cost else null end,'grossMargin',case when t.lines>0 and t.lines=t.covered_lines then t.covered_revenue-t.covered_cost else null end,
 'products',coalesce((select jsonb_agg(jsonb_build_object('productId',g.product_id,'productName',g.product_name,'lines',g.lines,'coveredLines',g.covered_lines,'revenue',g.revenue,'coveredRevenue',g.covered_revenue,'coveredCost',g.covered_cost,'coveredMargin',case when g.covered_lines>0 then g.covered_revenue-g.covered_cost else null end,'grossMargin',case when g.lines=g.covered_lines then g.covered_revenue-g.covered_cost else null end) order by g.product_id) from grouped g),'[]'::jsonb)) into answer from totals t;
 return answer;
end $$;
revoke all on function jc_private.jc_profitability_report(date,date) from public,anon,authenticated;
grant execute on function jc_private.jc_profitability_report(date,date) to authenticated;
create function public.jc_profitability_report(p_from date,p_to date) returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.jc_profitability_report(p_from,p_to)$$;
revoke all on function public.jc_profitability_report(date,date) from public,anon,authenticated;
grant execute on function public.jc_profitability_report(date,date) to authenticated;

-- Validated read-only work queue. No scheduled job, message sending or mutation.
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
