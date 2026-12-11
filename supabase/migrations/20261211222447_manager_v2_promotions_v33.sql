-- Candidate only: do not apply to hosted Supabase until checkout and UI are integrated.
create table jc_private.promotions_v33 (
 id uuid primary key,
 name text not null check (length(name) between 1 and 120 and name=trim(name)),
 enabled boolean not null default false,
 starts_at timestamptz not null,
 ends_at timestamptz not null check (ends_at>starts_at),
 discount_kind text not null check (discount_kind in ('percent','fixed')),
 discount_value integer not null check (discount_value>0 and (discount_kind='percent' and discount_value<=99 or discount_kind='fixed' and discount_value<999999999)),
 version integer not null check(version>0),
 updated_at timestamptz not null default now(),
 updated_by uuid not null references auth.users(id)
);
create table jc_private.promotion_targets_v33 (
 promotion_id uuid not null references jc_private.promotions_v33(id),
 product_id text not null,
 duration text not null,
 primary key(promotion_id,product_id,duration)
);
create index promotion_targets_v33_formula_idx on jc_private.promotion_targets_v33(product_id,duration);
create table jc_private.promotion_revisions_v33 (
 request_id uuid primary key,
 promotion_id uuid not null references jc_private.promotions_v33(id),
 actor uuid not null references auth.users(id),
 version integer not null,
 payload jsonb not null,
 snapshot jsonb not null,
 created_at timestamptz not null default now(),
 unique(promotion_id,version)
);
alter table jc_private.promotions_v33 enable row level security;
alter table jc_private.promotion_targets_v33 enable row level security;
alter table jc_private.promotion_revisions_v33 enable row level security;
revoke all on jc_private.promotions_v33,jc_private.promotion_targets_v33,jc_private.promotion_revisions_v33 from public,anon,authenticated;

create function jc_private.promotion_price_v33(p_regular integer,p_kind text,p_value integer)
returns integer language sql immutable set search_path='' as $$
 select case when p_regular between 1 and 999999999 and p_value>0 and
 ((p_kind='percent' and p_value<=99) or (p_kind='fixed' and p_value<999999999))
 then case when s between 1 and p_regular-1 then (p_regular-s)::integer else null end else null end
 from (select case p_kind when 'percent' then round(p_regular::numeric*p_value/100) when 'fixed' then p_value::numeric else null end as s) q
$$;
revoke all on function jc_private.promotion_price_v33(integer,text,integer) from public,anon,authenticated;

create function jc_private.promotion_snapshot_v33(p_id uuid)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',p.id,'name',p.name,'enabled',p.enabled,'startsAt',p.starts_at,'endsAt',p.ends_at,'discount',jsonb_build_object('kind',p.discount_kind,'value',p.discount_value),'version',p.version,
 'targets',coalesce((select jsonb_agg(jsonb_build_object('productId',t.product_id,'duration',t.duration) order by t.product_id,t.duration) from jc_private.promotion_targets_v33 t where t.promotion_id=p.id),'[]'::jsonb))
 from jc_private.promotions_v33 p where p.id=p_id
$$;
revoke all on function jc_private.promotion_snapshot_v33(uuid) from public,anon,authenticated;

create function public.jc_save_promotion_v33(p_request uuid,p_id uuid,p_expected_version integer,p_name text,p_enabled boolean,p_starts timestamptz,p_ends timestamptz,p_kind text,p_value integer,p_targets jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); v_id uuid; prior jc_private.promotion_revisions_v33%rowtype; cur jc_private.promotions_v33%rowtype; payload jsonb; canonical jsonb; snap jsonb; v_version integer;
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_request is null or p_id is null or p_expected_version is null or p_expected_version<0 or p_name is null or length(trim(p_name)) not between 1 and 120 or p_name~'[[:cntrl:]]' or p_enabled is null or p_starts is null or p_ends is null or not isfinite(p_starts) or not isfinite(p_ends) or p_starts>=p_ends or p_kind is null or p_kind not in ('percent','fixed') or p_value is null or p_value<1 or (p_kind='percent' and p_value>99) or (p_kind='fixed' and p_value>=999999999) then raise exception 'Invalid promotion';end if;
 if p_targets is null or jsonb_typeof(p_targets)<>'array' or octet_length(p_targets::text)>100000 then raise exception 'Invalid targets';end if;
 if jsonb_array_length(p_targets) not between 1 and 500 then raise exception 'Invalid targets';end if;
 if exists(select 1 from jsonb_array_elements(p_targets) t where jsonb_typeof(t)<>'object' or jsonb_typeof(t->'productId') is distinct from 'string' or jsonb_typeof(t->'duration') is distinct from 'string' or length(t->>'productId') not between 1 and 128 or length(t->>'duration') not between 1 and 128) then raise exception 'Invalid targets';end if;
 if (select count(distinct (t->>'productId',t->>'duration')) from jsonb_array_elements(p_targets) t)<>jsonb_array_length(p_targets) then raise exception 'Duplicate targets';end if;
 select jsonb_agg(jsonb_build_object('productId',t->>'productId','duration',t->>'duration') order by t->>'productId',t->>'duration') into canonical from jsonb_array_elements(p_targets) t;
 payload:=jsonb_build_object('id',p_id,'version',p_expected_version,'name',trim(p_name),'enabled',p_enabled,'starts',p_starts,'ends',p_ends,'kind',p_kind,'value',p_value,'targets',canonical);
 -- Same lock will serialize promotion writes and checkout admission when integrated.
 perform pg_advisory_xact_lock(hashtextextended('jc-direct-request',0));
 select * into prior from jc_private.promotion_revisions_v33 where request_id=p_request;
 if found then
  if prior.actor<>actor or prior.payload<>payload then raise exception 'Request already used';end if;
  return prior.snapshot;
 end if;
 select * into cur from jc_private.promotions_v33 where id=p_id for update;
 if found then
  if cur.version<>p_expected_version then raise exception 'Promotion changed';end if;
  v_version:=cur.version+1;
 else
  if p_expected_version<>0 then raise exception 'Promotion changed';end if;
  v_version:=1;
 end if;
 -- Disabled campaigns can be edited even after a formula is retired; enabling requires valid saleable formulas.
 if p_enabled then
  perform q.product_id from public.jc_prices q join public.jc_products d on d.id=q.product_id join jsonb_array_elements(canonical) t on q.product_id=t->>'productId' and q.duration=t->>'duration' order by q.product_id,q.duration for share of q,d;
  if exists(select 1 from jsonb_array_elements(canonical) t left join public.jc_prices q on q.product_id=t->>'productId' and q.duration=t->>'duration' left join public.jc_products d on d.id=q.product_id where q.product_id is null or not q.active or not d.active or d.availability is distinct from 'available' or jc_private.promotion_price_v33(q.unit_price,p_kind,p_value) is null) then raise exception 'Unavailable or invalid promotion formula';end if;
 end if;
 -- Limit total active/scheduled campaigns to keep public projection bounded.
 if p_enabled and p_ends>now() and (select count(*) from jc_private.promotions_v33 p where p.enabled and p.ends_at>now() and p.id<>p_id)>=100 then raise exception 'Promotion limit';end if;
 insert into jc_private.promotions_v33(id,name,enabled,starts_at,ends_at,discount_kind,discount_value,version,updated_by)
 values(p_id,trim(p_name),p_enabled,p_starts,p_ends,p_kind,p_value,v_version,actor)
 on conflict(id) do update set name=excluded.name,enabled=excluded.enabled,starts_at=excluded.starts_at,ends_at=excluded.ends_at,discount_kind=excluded.discount_kind,discount_value=excluded.discount_value,version=excluded.version,updated_at=now(),updated_by=actor;
 delete from jc_private.promotion_targets_v33 where promotion_id=p_id;
 insert into jc_private.promotion_targets_v33(promotion_id,product_id,duration) select p_id,t->>'productId',t->>'duration' from jsonb_array_elements(canonical) t;
 snap:=jc_private.promotion_snapshot_v33(p_id);
 insert into jc_private.promotion_revisions_v33(request_id,promotion_id,actor,version,payload,snapshot) values(p_request,p_id,actor,v_version,payload,snap);
 return snap;
end $$;
revoke all on function public.jc_save_promotion_v33(uuid,uuid,integer,text,boolean,timestamptz,timestamptz,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.jc_save_promotion_v33(uuid,uuid,integer,text,boolean,timestamptz,timestamptz,text,integer,jsonb) to authenticated;

create function public.jc_list_promotions_v33()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jc_private.promotion_snapshot_v33(p.id) order by p.updated_at desc,p.id) from (select * from jc_private.promotions_v33 order by updated_at desc,id limit 500) p),'[]'::jsonb);
end $$;
revoke all on function public.jc_list_promotions_v33() from public,anon,authenticated;
grant execute on function public.jc_list_promotions_v33() to authenticated;

create function public.jc_promotion_history_v33(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(r.snapshot order by r.version desc) from (select snapshot,version from jc_private.promotion_revisions_v33 where promotion_id=p_id order by version desc limit 100) r),'[]'::jsonb);
end $$;
revoke all on function public.jc_promotion_history_v33(uuid) from public,anon,authenticated;
grant execute on function public.jc_promotion_history_v33(uuid) to authenticated;

-- Internal quote is shared by future checkout integration and public projection.
create function jc_private.effective_promotion_v33(p_product text,p_duration text,p_regular integer,p_now timestamptz)
returns table(promotion_id uuid,promotion_name text,price integer,ends_at timestamptz)
language sql stable set search_path='' as $$
 select p.id,p.name,v.price,p.ends_at from jc_private.promotions_v33 p join jc_private.promotion_targets_v33 t on t.promotion_id=p.id
 cross join lateral (select jc_private.promotion_price_v33(p_regular,p.discount_kind,p.discount_value) as price) v
 where t.product_id=p_product and t.duration=p_duration and p.enabled and p.starts_at<=p_now and p.ends_at>p_now and v.price is not null
 order by v.price,p.id limit 1
$$;
revoke all on function jc_private.effective_promotion_v33(text,text,integer,timestamptz) from public,anon,authenticated;

create function public.jc_public_promotions_v33()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('productId',q.product_id,'duration',q.duration,'regularPrice',q.unit_price,'price',v.price,'promotionId',v.promotion_id,'promotionName',v.promotion_name,'endsAt',v.ends_at) order by q.product_id,q.duration),'[]'::jsonb)
 from public.jc_prices q join public.jc_products d on d.id=q.product_id
 cross join lateral jc_private.effective_promotion_v33(q.product_id,q.duration,q.unit_price,now()) v
 where q.active and d.active and d.availability='available'
$$;
revoke all on function public.jc_public_promotions_v33() from public,anon,authenticated;
grant execute on function public.jc_public_promotions_v33() to anon,authenticated;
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
