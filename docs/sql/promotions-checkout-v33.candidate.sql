-- Checkout integration candidate; must be released together with promotion-aware Store.
-- Original validation and price calculation preserved for legacy ordinary requests.
create function jc_private.direct_regular_quote_v33(p_items jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare n int; result jsonb; total bigint;
begin
 if p_items is null or jsonb_typeof(p_items)<>'array' or octet_length(p_items::text)>30000 then raise exception 'Invalid items';end if;
 if jsonb_array_length(p_items) not between 1 and 50 then raise exception 'Invalid item count';end if;
 if exists(select 1 from jsonb_array_elements(p_items) x where jsonb_typeof(x)<>'object' or not (x ?& array['product_id','duration','quantity']) or jsonb_typeof(x->'quantity')<>'number' or (x->>'quantity') !~ '^[1-9][0-9]?$') then raise exception 'Invalid item';end if;
 if (select count(distinct (x->>'product_id',x->>'duration')) from jsonb_array_elements(p_items) x)<>jsonb_array_length(p_items) then raise exception 'Duplicate item';end if;
 perform p.product_id from public.jc_prices p join public.jc_products d on d.id=p.product_id join jsonb_array_elements(p_items) x on x->>'product_id'=p.product_id and x->>'duration'=p.duration order by p.product_id,p.duration for share of p,d;
 select count(*),sum(p.unit_price::bigint*(x->>'quantity')::int),jsonb_agg(jsonb_build_object('product_id',d.id,'product_name',d.name,'duration',p.duration,'quantity',(x->>'quantity')::int,'unit_price',p.unit_price) order by d.id,p.duration)
 into n,total,result from jsonb_array_elements(p_items) x join public.jc_prices p on p.product_id=x->>'product_id' and p.duration=x->>'duration' join public.jc_products d on d.id=p.product_id where p.active and d.active and d.availability='available';
 if n<>jsonb_array_length(p_items) or total is null or total>2147483647 then raise exception 'Unavailable offer';end if;
 return jsonb_build_object('amount',total,'items',result);
end $$;
revoke all on function jc_private.direct_regular_quote_v33(jsonb) from public,anon,authenticated;


create or replace function jc_private.direct_quote(p_items jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare regular jsonb; result jsonb; total bigint;
begin
 -- This function validates all lines and locks active available formulas/products.
 regular:=jc_private.direct_regular_quote_v33(p_items);
 select jsonb_agg(case when v.promotion_id is null then x else x || jsonb_build_object('regular_unit_price',(x->>'unit_price')::int,'unit_price',v.price,'promotion_id',v.promotion_id,'promotion_name',v.promotion_name,'promotion_ends_at',v.ends_at,'months',q.months) end order by x->>'product_id',x->>'duration'),
 sum(coalesce(v.price,(x->>'unit_price')::int)::bigint*(x->>'quantity')::int)
 into result,total from jsonb_array_elements(regular->'items') x
 join public.jc_prices q on q.product_id=x->>'product_id' and q.duration=x->>'duration'
 left join lateral jc_private.effective_promotion_v33(x->>'product_id',x->>'duration',(x->>'unit_price')::int,now()) v on true;
 if total is null or total<1 or total>2147483647 then raise exception 'Unavailable offer';end if;
 return jsonb_build_object('amount',total,'items',result);
end $$;
revoke all on function jc_private.direct_quote(jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.jc_start_direct_payment(p_token text, p_method text, p_name text, p_phone text, p_items jsonb, p_expected_amount integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare account jc_private.direct_accounts%rowtype; quote jsonb; prior jc_private.direct_requests%rowtype; rid uuid;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' or p_name is null or length(trim(p_name)) not between 1 and 100 or p_name ~ '[[:cntrl:]]' or p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' or p_expected_amount is null or p_expected_amount<=0 then raise exception 'Invalid request';end if;
 -- Serialize admission to protect quotas and cleanup. The phone is not verified; external abuse controls are still required.
 perform pg_advisory_xact_lock(hashtextextended('jc-direct-request',0));
 if not jc_private.direct_checkout_enabled() then raise exception 'Checkout disabled';end if;
 select * into account from jc_private.direct_accounts where method=p_method and enabled for share;
 if not found then raise exception 'Method unavailable';end if;
 -- Validate cart structure even on replay; ignore browser-supplied price and campaign fields.
 if p_items is null or jsonb_typeof(p_items)<>'array' or octet_length(p_items::text)>30000 then raise exception 'Invalid items';end if;
 if jsonb_array_length(p_items) not between 1 and 50 then raise exception 'Invalid item count';end if;
 if exists(select 1 from jsonb_array_elements(p_items) x where jsonb_typeof(x)<>'object' or not (x ?& array['product_id','duration','quantity']) or jsonb_typeof(x->'quantity')<>'number' or (x->>'quantity') !~ '^[1-9][0-9]?$') then raise exception 'Invalid item';end if;
 if (select count(distinct (x->>'product_id',x->>'duration')) from jsonb_array_elements(p_items) x)<>jsonb_array_length(p_items) then raise exception 'Duplicate item';end if;
 select * into prior from jc_private.direct_requests where token_hash=sha256(convert_to(p_token,'UTF8'));
 if found then
  if prior.method=p_method and prior.customer_name=trim(p_name) and prior.customer_phone=p_phone and prior.amount=p_expected_amount and prior.recipient=account.recipient and prior.holder=account.holder and prior.expires_at>now()
   and (select jsonb_agg(jsonb_build_array(x->>'product_id',x->>'duration',(x->>'quantity')::int) order by x->>'product_id',x->>'duration') from jsonb_array_elements(prior.items) x)
    =(select jsonb_agg(jsonb_build_array(x->>'product_id',x->>'duration',(x->>'quantity')::int) order by x->>'product_id',x->>'duration') from jsonb_array_elements(p_items) x)
  then return prior.id;end if;
  raise exception 'Request already used';
 end if;
 quote:=jc_private.direct_quote(p_items);
 if (quote->>'amount')::int<>p_expected_amount then raise exception 'Price changed';end if;
 -- Purge only stale, unpaid, proof-less requests after the extra proof submission window.
 delete from jc_private.direct_requests r where r.id in (select x.id from jc_private.direct_requests x where x.expires_at+interval '7 days'<=now() and x.order_id is null and not exists(select 1 from jc_private.direct_proofs p where p.request_id=x.id) order by x.created_at limit 200 for update skip locked);
 if (select count(*) from jc_private.direct_requests where customer_phone=p_phone and created_at>now()-interval '24 hours')>=10 then raise exception 'Phone request limit';end if;
 if (select count(*) from jc_private.direct_requests where created_at>now()-interval '24 hours')>=200 then raise exception 'Checkout temporarily unavailable';end if;
 if (select count(*) from jc_private.direct_requests)>=3000 then raise exception 'Checkout temporarily unavailable';end if;
 insert into jc_private.direct_requests(token_hash,method,recipient,holder,amount,customer_name,customer_phone,items) values(sha256(convert_to(p_token,'UTF8')),account.method,account.recipient,account.holder,p_expected_amount,trim(p_name),p_phone,quote->'items') returning id into rid;
 return rid;
end $function$;


-- Owner-only internal creation from a trusted stored request, never from submitted browser JSON.
-- The existing proof-verification function remains the sole caller. Snapshot prices are
-- retained even after expiration, while unavailable or changed-duration offers require manual resolution.
create function jc_private.create_promoted_direct_order_v33(p_customer uuid,p_request uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare r jc_private.direct_requests%rowtype; o uuid; n integer; total bigint;
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 select * into r from jc_private.direct_requests where id=p_request for update;
 if not found or r.order_id is not null or not exists(select 1 from jc_private.direct_proofs p where p.request_id=r.id) then raise exception 'Invalid stored request';end if;
 if not exists(select 1 from jsonb_array_elements(r.items) x where x ? 'promotion_id') then raise exception 'Not a promotional request';end if;
 perform q.product_id from public.jc_prices q join public.jc_products d on d.id=q.product_id join jsonb_array_elements(r.items) x on q.product_id=x->>'product_id' and q.duration=x->>'duration' order by q.product_id,q.duration for share of q,d;
 select count(*),sum((x->>'unit_price')::bigint*(x->>'quantity')::int) into n,total
 from jsonb_array_elements(r.items) x join public.jc_prices q on q.product_id=x->>'product_id' and q.duration=x->>'duration' join public.jc_products d on d.id=q.product_id
 where d.active and q.active and d.availability='available' and (x->>'unit_price')::int>0
 and (case when x ? 'promotion_id' then (x->>'regular_unit_price')::int>(x->>'unit_price')::int and q.months is not distinct from (x->>'months')::int else (x->>'unit_price')::int=q.unit_price end);
 if n<>jsonb_array_length(r.items) or total is distinct from r.amount::bigint then raise exception 'Quote changed; resolve manually';end if;
 insert into public.jc_orders(customer_id,total,created_by) values(p_customer,r.amount,auth.uid()) returning id into o;
 insert into public.jc_order_items(order_id,product_id,product_name,duration,months,quantity,unit_price)
 select o,x->>'product_id',x->>'product_name',x->>'duration',q.months,(x->>'quantity')::int,(x->>'unit_price')::int
 from jsonb_array_elements(r.items) x join public.jc_prices q on q.product_id=x->>'product_id' and q.duration=x->>'duration';
 insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'order.created',o);
 return o;
end $$;
revoke all on function jc_private.create_promoted_direct_order_v33(uuid,uuid) from public,anon,authenticated;

create or replace function jc_private.jc_accept_direct_payment(p_id uuid,p_verified_reference text) returns uuid language plpgsql security definer set search_path='' as $$
declare r jc_private.direct_requests%rowtype; p jc_private.direct_proofs%rowtype; q jsonb; c uuid; o uuid; existing_count bigint;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 select * into p from jc_private.direct_proofs where id=p_id;
 if not found or p_verified_reference is null or trim(p_verified_reference)<>p.reference then raise exception 'Reference mismatch';end if;
 select * into r from jc_private.direct_requests where id=p.request_id for update;
 if r.order_id is not null then return r.order_id;end if;
 -- Existing ordinary requests retain their original regular-price verification. A promotion starting later cannot invalidate them.
 if not exists(select 1 from jsonb_array_elements(r.items) x where x ? 'promotion_id') then
  q:=jc_private.direct_regular_quote_v33(r.items);
  if q->'items' is distinct from r.items or (q->>'amount')::int<>r.amount then raise exception 'Quote changed; resolve manually';end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('jc-direct-customer:'||r.customer_phone,0));
 select count(*) into existing_count from public.jc_customers where phone=r.customer_phone;
 if existing_count>1 then raise exception 'Duplicate customer; resolve manually';end if;
 select id into c from public.jc_customers where phone=r.customer_phone and name=r.customer_name;
 if existing_count=1 and c is null then raise exception 'Customer identity mismatch';end if;
 if c is null then c:=jc_private.jc_create_customer(r.customer_name,r.customer_phone);end if;
 if exists(select 1 from jsonb_array_elements(r.items) x where x ? 'promotion_id') then
  o:=jc_private.create_promoted_direct_order_v33(c,r.id);
 else
  o:=jc_private.jc_create_order(c,r.items);
 end if;
 perform jc_private.jc_set_order_status(o,'confirmed');
 perform jc_private.jc_record_payment(o,r.amount,r.method,p.reference);
 update jc_private.direct_requests set order_id=o where id=r.id;
 return o;
end $$;

