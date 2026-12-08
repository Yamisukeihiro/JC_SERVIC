-- Proposal: run only in the disposable SQL fixture until promoted to a generated migration.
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
