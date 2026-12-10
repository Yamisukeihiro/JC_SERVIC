-- P0-B candidate; not a deployed migration. Run only on an isolated test DB.
-- Existing catalogue, orders, customers, payment tables and register are untouched.
create table jc_private.services_v2 (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(trim(name)) between 1 and 120),
 active boolean not null default true
);
create table jc_private.plans_v2 (
 id uuid primary key default gen_random_uuid(),
 service_id uuid not null references jc_private.services_v2(id),
 product_id text references public.jc_products(id),
 label text not null check(length(trim(label)) between 1 and 120),
 months integer not null check(months between 1 and 24),
 price_xof integer not null check(price_xof > 0),
 version integer not null check(version > 0),
 active boolean not null default true,
 unique(service_id,label,version),
 unique(id,service_id)
);
create table jc_private.subscriptions_v2 (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references public.jc_customers(id),
 service_id uuid references jc_private.services_v2(id),
 historical_label text not null check(length(trim(historical_label)) between 1 and 120),
 source text not null check(source in ('manual','store','legacy_local','migration')),
 state text not null default 'draft' check(state in ('draft','open','suspended','cancelled','archived')),
 created_at timestamptz not null default now()
);
create table jc_private.subscription_periods_v2 (
 id uuid primary key default gen_random_uuid(),
 subscription_id uuid not null references jc_private.subscriptions_v2(id),
 plan_id uuid references jc_private.plans_v2(id),
 previous_period_id uuid,
 order_item_id uuid references public.jc_order_items(id),
 unit_number integer check(unit_number between 1 and 99),
 starts_on date not null,
 ends_on date not null,
 activation_state text not null default 'pending' check(activation_state in ('pending','activated','cancelled')),
 activated_at timestamptz,
 activated_by uuid references auth.users(id),
 agreed_price_xof integer check(agreed_price_xof > 0),
 created_at timestamptz not null default now(),
 check(ends_on > starts_on),
 check((order_item_id is null) = (unit_number is null)),
 check((activation_state = 'activated' and activated_at is not null and activated_by is not null)
    or (activation_state = 'pending' and activated_at is null and activated_by is null)
    or (activation_state = 'cancelled' and ((activated_at is null) = (activated_by is null)))),
 check(previous_period_id is distinct from id),
 unique(id,subscription_id),
 unique(previous_period_id),
 unique(order_item_id,unit_number),
 foreign key(previous_period_id,subscription_id) references jc_private.subscription_periods_v2(id,subscription_id)
);
create table jc_private.subscription_events_v2 (
 id uuid primary key default gen_random_uuid(),
 subscription_id uuid not null references jc_private.subscriptions_v2(id),
 period_id uuid,
 kind text not null check(kind in ('created','activated','renewed','suspended','resumed','cancelled','archived','imported','corrected')),
 actor_id uuid not null references auth.users(id),
 occurred_at timestamptz not null default now(),
 foreign key(period_id,subscription_id) references jc_private.subscription_periods_v2(id,subscription_id)
);
create table jc_private.subscription_import_ledger_v2 (
 source text not null check(source in ('manual_register','store_subscription','legacy_local')),
 legacy_id uuid not null,
 period_id uuid not null,
 subscription_id uuid not null,
 source_hash text not null check(source_hash ~ '^[0-9a-f]{64}$'),
 imported_at timestamptz not null default now(),
 primary key(source,legacy_id),
 foreign key(period_id,subscription_id) references jc_private.subscription_periods_v2(id,subscription_id)
);
create index subscriptions_v2_customer_idx on jc_private.subscriptions_v2(customer_id);
create index subscription_periods_v2_subscription_idx on jc_private.subscription_periods_v2(subscription_id,starts_on);
create index subscription_periods_v2_ends_idx on jc_private.subscription_periods_v2(ends_on);
create index subscription_events_v2_subscription_idx on jc_private.subscription_events_v2(subscription_id,occurred_at);
-- Deny all direct browser access, including authenticated roles. No public RPC yet.
do $$
declare t text;
begin
 foreach t in array array['services_v2','plans_v2','subscriptions_v2','subscription_periods_v2','subscription_events_v2','subscription_import_ledger_v2']
 loop
  execute format('alter table jc_private.%I enable row level security',t);
  execute format('revoke all on table jc_private.%I from public, anon, authenticated',t);
 end loop;
end $$;
-- A renewal must never overlap an uncancelled period. Serialize on parent row
-- and check service/plan and Store customer ownership before any period write.
create function jc_private.validate_subscription_period_v2() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare s jc_private.subscriptions_v2%rowtype; item_customer uuid; item_quantity integer; plan_service uuid; previous_end date;
begin
 if tg_op='UPDATE' and (new.subscription_id is distinct from old.subscription_id or new.id is distinct from old.id
   or new.previous_period_id is distinct from old.previous_period_id or new.starts_on is distinct from old.starts_on or new.ends_on is distinct from old.ends_on
   or new.plan_id is distinct from old.plan_id or new.order_item_id is distinct from old.order_item_id or new.unit_number is distinct from old.unit_number
   or new.agreed_price_xof is distinct from old.agreed_price_xof) then
  raise exception 'Period identity and dates are immutable';
 end if;
 select * into strict s from jc_private.subscriptions_v2 where id=new.subscription_id for update;
 if new.plan_id is not null then
  select service_id into strict plan_service from jc_private.plans_v2 where id=new.plan_id;
  if s.service_id is distinct from plan_service then raise exception 'Plan/service mismatch'; end if;
 end if;
 if new.order_item_id is not null then
  select o.customer_id,i.quantity into strict item_customer,item_quantity from public.jc_order_items i join public.jc_orders o on o.id=i.order_id where i.id=new.order_item_id;
  if item_customer is distinct from s.customer_id or new.unit_number>item_quantity then raise exception 'Order/customer/unit mismatch'; end if;
 end if;
 if new.previous_period_id is not null then
  select ends_on into strict previous_end from jc_private.subscription_periods_v2 where id=new.previous_period_id and subscription_id=new.subscription_id;
  if new.starts_on < previous_end then raise exception 'Renewal overlaps previous period'; end if;
 end if;
 if new.activation_state <> 'cancelled' and exists(select 1 from jc_private.subscription_periods_v2 p where p.subscription_id=new.subscription_id and p.id<>new.id and p.activation_state<>'cancelled' and p.starts_on<new.ends_on and p.ends_on>new.starts_on) then
  raise exception 'Overlapping subscription periods';
 end if;
 return new;
end $$;
revoke all on function jc_private.validate_subscription_period_v2() from public, anon, authenticated;
create trigger validate_subscription_period_v2 before insert or update on jc_private.subscription_periods_v2 for each row execute function jc_private.validate_subscription_period_v2();
-- Financial integration is deliberately deferred: existing verified payments
-- remain the source of truth; no ledger row is created by a subscription.
