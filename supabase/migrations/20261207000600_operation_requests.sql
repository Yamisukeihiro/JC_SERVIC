-- Additive request deduplication and one non-cancelled renewal per subscription.
begin;
create table jc_private.operation_requests (
 request_id uuid primary key, actor uuid not null references auth.users(id),
 action text not null check(action in ('customer','order','renewal')),
 payload jsonb not null, result_id uuid not null, created_at timestamptz not null default now()
);
alter table jc_private.operation_requests enable row level security;
revoke all on jc_private.operation_requests from public,anon,authenticated;
create index operation_requests_actor_idx on jc_private.operation_requests(actor);
create table jc_private.renewal_orders (
 order_id uuid primary key references public.jc_orders(id),
 subscription_id uuid not null references public.jc_subscriptions(id),
 created_at timestamptz not null default now()
);
alter table jc_private.renewal_orders enable row level security;
revoke all on jc_private.renewal_orders from public,anon,authenticated;
create index renewal_orders_subscription_idx on jc_private.renewal_orders(subscription_id);
create function jc_private.jc_submit_operation(p_request uuid,p_action text,p_payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare prior jc_private.operation_requests%rowtype; v_actor uuid:=auth.uid(); v_id uuid; v_sub uuid; v_customer uuid; v_product text; v_duration text;
begin
 if v_actor is null or coalesce(jc_private.staff_role(),'') not in ('owner','operator') then raise exception 'Access denied' using errcode='42501';end if;
 if p_request is null or p_action is null or p_action not in ('customer','order','renewal') or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>30000 then raise exception 'Invalid operation';end if;
 -- A transaction-scoped advisory lock serializes identical request IDs.
 perform pg_advisory_xact_lock(hashtextextended('jc-operation:'||p_request::text,0));
 select * into prior from jc_private.operation_requests where request_id=p_request;
 if found then
  if prior.actor<>v_actor or prior.action<>p_action or prior.payload<>p_payload then raise exception 'Request already used';end if;
  return prior.result_id;
 end if;
 if p_action='customer' then
  if not (p_payload ?& array['name','phone']) or jsonb_typeof(p_payload->'name')<>'string' or jsonb_typeof(p_payload->'phone')<>'string' then raise exception 'Invalid customer';end if;
  v_id:=jc_private.jc_create_customer(p_payload->>'name',p_payload->>'phone');
 elsif p_action='order' then
  v_id:=jc_private.jc_create_order((p_payload->>'customer_id')::uuid,p_payload->'items');
 else
  v_sub:=(p_payload->>'subscription_id')::uuid;
  select o.customer_id,i.product_id,i.duration into v_customer,v_product,v_duration
  from public.jc_subscriptions s join public.jc_order_items i on i.id=s.order_item_id join public.jc_orders o on o.id=i.order_id
  where s.id=v_sub and s.starts_on<=(now() at time zone 'UTC')::date and o.status='fulfilled' and i.months is not null
  for update of s;
  if not found then raise exception 'Invalid renewal source';end if;
  if exists(select 1 from jc_private.renewal_orders r join public.jc_orders o on o.id=r.order_id where r.subscription_id=v_sub and o.status<>'cancelled') then raise exception 'Renewal already exists' using errcode='23505';end if;
  -- The original subscription defines customer, product and formula; callers cannot override them.
  v_id:=jc_private.jc_create_order(v_customer,jsonb_build_array(jsonb_build_object('product_id',v_product,'duration',v_duration,'quantity',1)));
  insert into jc_private.renewal_orders(order_id,subscription_id) values(v_id,v_sub);
  insert into public.jc_audit(actor,action,entity_id) values(v_actor,'subscription.renewal_order_created',v_id);
 end if;
 insert into jc_private.operation_requests(request_id,actor,action,payload,result_id) values(p_request,v_actor,p_action,p_payload,v_id);
 return v_id;
end $$;
revoke all on function jc_private.jc_submit_operation(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function jc_private.jc_submit_operation(uuid,text,jsonb) to authenticated;
create function public.jc_submit_operation(p_request uuid,p_action text,p_payload jsonb) returns uuid language sql security invoker set search_path='' as $$select jc_private.jc_submit_operation(p_request,p_action,p_payload)$$;
revoke all on function public.jc_submit_operation(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.jc_submit_operation(uuid,text,jsonb) to authenticated;
commit;
