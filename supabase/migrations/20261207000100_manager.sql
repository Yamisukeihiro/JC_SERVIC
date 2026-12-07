-- JC Services Manager: private commercial data, explicit role checks.
begin;
create schema if not exists jc_private;
revoke all on schema jc_private from public, anon, authenticated;
create table jc_private.staff (
 user_id uuid primary key references auth.users(id) on delete cascade,
 role text not null check (role in ('owner','operator')),
 enabled boolean not null default true,
 created_at timestamptz not null default now()
);
revoke all on jc_private.staff from public, anon, authenticated;
create function jc_private.staff_role() returns text language sql stable security definer set search_path='' as $$
 select role from jc_private.staff where user_id=auth.uid() and enabled
$$;
revoke all on function jc_private.staff_role() from public, anon, authenticated;
grant usage on schema jc_private to authenticated;
grant execute on function jc_private.staff_role() to authenticated;
-- Tables are deliberately not exposed to anonymous visitors.
create table public.jc_products (
 id text primary key, name text not null, category text not null,
 base_duration text not null, base_price integer not null check(base_price>0),
 active boolean not null default true,
 availability text not null default 'unknown' check(availability in ('unknown','available','unavailable'))
);
create table public.jc_prices (
 product_id text not null references public.jc_products(id),
 duration text not null, unit_price integer not null check(unit_price>0),
 months integer check(months in (1,3,6,12,24)), active boolean not null default true,
 primary key(product_id,duration)
);
create table public.jc_customers (
 id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 100),
 phone text not null check(phone ~ '^\+[1-9][0-9]{7,14}$'),
 created_at timestamptz not null default now(), created_by uuid not null references auth.users(id)
);
create table public.jc_orders (
 id uuid primary key default gen_random_uuid(), customer_id uuid not null references public.jc_customers(id),
 status text not null default 'pending' check(status in ('pending','confirmed','fulfilled','cancelled')),
 currency text not null default 'XOF' check(currency='XOF'),
 total integer not null check(total>0),
 created_at timestamptz not null default now(), created_by uuid not null references auth.users(id)
);
create table public.jc_order_items (
 id uuid primary key default gen_random_uuid(), order_id uuid not null references public.jc_orders(id),
 product_id text not null references public.jc_products(id), product_name text not null, duration text not null,
 months integer check(months in (1,3,6,12,24)), quantity integer not null check(quantity between 1 and 99),
 unit_price integer not null check(unit_price>0), line_total integer generated always as (quantity*unit_price) stored,
 unique(order_id,product_id,duration)
);
create table public.jc_payments (
 id uuid primary key default gen_random_uuid(), order_id uuid not null references public.jc_orders(id),
 amount integer not null check(amount>0), method text not null check(method in ('wave','orange','moov','mtn','card','cash')),
 reference text not null check(length(trim(reference)) between 1 and 120),
 verified_at timestamptz not null default now(), verified_by uuid not null references auth.users(id),
 unique(method,reference)
);
create table public.jc_subscriptions (
 id uuid primary key default gen_random_uuid(), order_item_id uuid not null references public.jc_order_items(id),
 unit_number integer not null check(unit_number between 1 and 99),
 starts_on date not null, expires_on date not null check(expires_on>starts_on),
 created_at timestamptz not null default now(), unique(order_item_id,unit_number)
);
create table public.jc_audit (
 id uuid primary key default gen_random_uuid(), actor uuid not null references auth.users(id),
 action text not null, entity_id uuid not null, created_at timestamptz not null default now()
);
create index on public.jc_orders(customer_id);
create index on public.jc_orders(status,created_at);
create index on public.jc_order_items(order_id);
create index on public.jc_payments(order_id);
create index on public.jc_subscriptions(expires_on);
do $$ declare t text; begin
 foreach t in array array['jc_products','jc_prices','jc_customers','jc_orders','jc_order_items','jc_payments','jc_subscriptions','jc_audit'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('create policy staff_read on public.%I for select to authenticated using ((select jc_private.staff_role()) in (''owner'',''operator''))',t);
 end loop;
end $$;
drop policy staff_read on public.jc_audit;
create policy owner_read on public.jc_audit for select to authenticated using ((select jc_private.staff_role())='owner');
-- Only controlled RPCs can change commercial records. No client-provided prices.
create function public.jc_my_role() returns text language sql stable security invoker set search_path='' as $$ select jc_private.staff_role() $$;
create function public.jc_create_customer(p_name text,p_phone text) returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if coalesce(jc_private.staff_role(),'') not in ('owner','operator') then raise exception 'Access denied' using errcode='42501'; end if;
 insert into public.jc_customers(name,phone,created_by) values(trim(p_name),trim(p_phone),auth.uid()) returning id into v_id;
 insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'customer.created',v_id);
 return v_id;
end $$;
create function public.jc_create_order(p_customer uuid,p_items jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_total bigint; v_count integer;
begin
 if coalesce(jc_private.staff_role(),'') not in ('owner','operator') then raise exception 'Access denied' using errcode='42501'; end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' then raise exception 'Invalid items'; end if;
 if jsonb_array_length(p_items) not between 1 and 50 then raise exception 'Invalid item count'; end if;
 -- Validate input and reject duplicate lines. Lock prices/products against concurrent changes.
 if exists(select 1 from jsonb_array_elements(p_items) x where jsonb_typeof(x)<>'object' or not (x ?& array['product_id','duration','quantity']) or jsonb_typeof(x->'quantity')<>'number' or (x->>'quantity') !~ '^[1-9][0-9]?$') then raise exception 'Invalid item'; end if;
 if (select count(distinct (x->>'product_id',x->>'duration')) from jsonb_array_elements(p_items) x)<>jsonb_array_length(p_items) then raise exception 'Duplicate item'; end if;
 perform p.product_id from public.jc_prices p join public.jc_products d on d.id=p.product_id join jsonb_array_elements(p_items) x on x->>'product_id'=p.product_id and x->>'duration'=p.duration for share of p,d;
 select count(*),sum(p.unit_price::bigint*(x->>'quantity')::int) into v_count,v_total
 from jsonb_array_elements(p_items) x join public.jc_prices p on p.product_id=x->>'product_id' and p.duration=x->>'duration'
 join public.jc_products d on d.id=p.product_id where p.active and d.active and d.availability<>'unavailable';
 if v_count<>jsonb_array_length(p_items) or v_total is null or v_total>2147483647 then raise exception 'Unavailable or invalid offer'; end if;
 insert into public.jc_orders(customer_id,total,created_by) values(p_customer,v_total::int,auth.uid()) returning id into v_id;
 insert into public.jc_order_items(order_id,product_id,product_name,duration,months,quantity,unit_price)
 select v_id,d.id,d.name,p.duration,p.months,(x->>'quantity')::int,p.unit_price from jsonb_array_elements(p_items) x join public.jc_prices p on p.product_id=x->>'product_id' and p.duration=x->>'duration' join public.jc_products d on d.id=p.product_id;
 insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'order.created',v_id);
 return v_id;
end $$;
create function public.jc_set_order_status(p_order uuid,p_status text) returns void language plpgsql security definer set search_path='' as $$
declare v_status text; v_total int; v_paid bigint;
begin
 if coalesce(jc_private.staff_role(),'') not in ('owner','operator') then raise exception 'Access denied' using errcode='42501'; end if;
 select status,total into v_status,v_total from public.jc_orders where id=p_order for update;
 if not found then raise exception 'Order not found'; end if;
 select coalesce(sum(amount),0) into v_paid from public.jc_payments where order_id=p_order;
 if not coalesce((v_status='pending' and p_status='confirmed') or (v_status in ('pending','confirmed') and p_status='cancelled' and v_paid=0) or (v_status='confirmed' and p_status='fulfilled' and v_paid=v_total),false) then raise exception 'Invalid transition'; end if;
 update public.jc_orders set status=p_status where id=p_order;
 insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'order.'||p_status,p_order);
end $$;
create function public.jc_record_payment(p_order uuid,p_amount int,p_method text,p_reference text) returns uuid language plpgsql security definer set search_path='' as $$
declare v_total int; v_status text; v_paid bigint; v_id uuid;
begin
 if coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501'; end if;
 select total,status into v_total,v_status from public.jc_orders where id=p_order for update;
 if not found or v_status<>'confirmed' then raise exception 'Order must be confirmed'; end if;
 select coalesce(sum(amount),0) into v_paid from public.jc_payments where order_id=p_order;
 if p_amount is null or p_amount<=0 or v_paid+p_amount>v_total then raise exception 'Invalid payment amount'; end if;
 insert into public.jc_payments(order_id,amount,method,reference,verified_by) values(p_order,p_amount,p_method,trim(p_reference),auth.uid()) returning id into v_id;
 insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'payment.manually_verified',v_id);
 return v_id;
end $$;
create function public.jc_activate_subscription(p_item uuid,p_unit int,p_start date) returns uuid language plpgsql security definer set search_path='' as $$
declare v_item public.jc_order_items%rowtype; v_id uuid;
begin
 if coalesce(jc_private.staff_role(),'') not in ('owner','operator') then raise exception 'Access denied' using errcode='42501'; end if;
 select i.* into v_item from public.jc_order_items i join public.jc_orders o on o.id=i.order_id where i.id=p_item and o.status='fulfilled';
 if not found or v_item.months is null or p_unit is null or p_unit not between 1 and v_item.quantity or p_start is null then raise exception 'Invalid subscription'; end if;
 insert into public.jc_subscriptions(order_item_id,unit_number,starts_on,expires_on) values(p_item,p_unit,p_start,case when v_item.duration='1 an (365 jours)' then p_start+365 else (p_start+make_interval(months=>v_item.months))::date end) returning id into v_id;
 insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'subscription.activated',v_id);
 return v_id;
end $$;
revoke all on function public.jc_my_role(),public.jc_create_customer(text,text),public.jc_create_order(uuid,jsonb),public.jc_set_order_status(uuid,text),public.jc_record_payment(uuid,int,text,text),public.jc_activate_subscription(uuid,int,date) from public,anon,authenticated;
grant execute on function public.jc_my_role(),public.jc_create_customer(text,text),public.jc_create_order(uuid,jsonb),public.jc_set_order_status(uuid,text),public.jc_record_payment(uuid,int,text,text),public.jc_activate_subscription(uuid,int,date) to authenticated;
commit;
