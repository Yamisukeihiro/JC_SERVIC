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
-- Candidate only. Install after P0-B schema on disposable database.
-- Private implementation; public invoker wrappers follow the existing Manager pattern.
create function jc_private.create_manual_v2(p_id uuid,p_period uuid,p_customer uuid,p_label text,p_start date,p_end date)
returns uuid language plpgsql security definer set search_path='' as $$
declare s jc_private.subscriptions_v2%rowtype; p jc_private.subscription_periods_v2%rowtype; actor uuid:=auth.uid();
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501'; end if;
 if p_id is null or p_period is null or p_customer is null or p_label is null or length(trim(p_label)) not between 1 and 120 or p_start is null or p_end is null or p_end<=p_start then raise exception 'Invalid subscription'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,0));
 select * into s from jc_private.subscriptions_v2 where id=p_id;
 if found then
  select * into p from jc_private.subscription_periods_v2 where id=p_period and subscription_id=p_id;
  if not found or s.source<>'manual' or s.customer_id<>p_customer or s.historical_label<>trim(p_label) or p.starts_on<>p_start or p.ends_on<>p_end or p.previous_period_id is not null then raise exception 'Request already used'; end if;
  return p_id;
 end if;
 insert into jc_private.subscriptions_v2(id,customer_id,historical_label,source,state) values(p_id,p_customer,trim(p_label),'manual','open');
 insert into jc_private.subscription_periods_v2(id,subscription_id,starts_on,ends_on) values(p_period,p_id,p_start,p_end);
 insert into jc_private.subscription_events_v2(subscription_id,period_id,kind,actor_id) values(p_id,p_period,'created',actor);
 return p_id;
end $$;

create function jc_private.activate_period_v2(p_period uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare p jc_private.subscription_periods_v2%rowtype; s jc_private.subscriptions_v2%rowtype; actor uuid:=auth.uid();
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501'; end if;
 select * into strict p from jc_private.subscription_periods_v2 where id=p_period;
 select * into strict s from jc_private.subscriptions_v2 where id=p.subscription_id for update;
 select * into strict p from jc_private.subscription_periods_v2 where id=p_period;
 if p.activation_state='activated' then return p_period; end if;
 if s.state<>'open' or p.activation_state<>'pending' or p.ends_on<=(now() at time zone 'UTC')::date then raise exception 'Invalid activation'; end if;
 update jc_private.subscription_periods_v2 set activation_state='activated',activated_at=now(),activated_by=actor where id=p_period;
 insert into jc_private.subscription_events_v2(subscription_id,period_id,kind,actor_id) values(s.id,p_period,'activated',actor);
 return p_period;
end $$;

create function jc_private.renew_manual_v2(p_subscription uuid,p_previous uuid,p_period uuid,p_start date,p_end date)
returns uuid language plpgsql security definer set search_path='' as $$
declare s jc_private.subscriptions_v2%rowtype; p jc_private.subscription_periods_v2%rowtype; prev jc_private.subscription_periods_v2%rowtype; actor uuid:=auth.uid();
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501'; end if;
 if p_period is null or p_previous is null or p_start is null or p_end is null or p_end<=p_start then raise exception 'Invalid renewal'; end if;
 select * into strict s from jc_private.subscriptions_v2 where id=p_subscription for update;
 select * into p from jc_private.subscription_periods_v2 where id=p_period;
 if found then
  if p.subscription_id<>p_subscription or p.previous_period_id is distinct from p_previous or p.starts_on<>p_start or p.ends_on<>p_end then raise exception 'Request already used'; end if;
  return p_period;
 end if;
 select * into strict prev from jc_private.subscription_periods_v2 where id=p_previous and subscription_id=p_subscription;
 if s.source<>'manual' or s.state<>'open' or prev.activation_state<>'activated' or p_start<prev.ends_on then raise exception 'Invalid renewal'; end if;
 insert into jc_private.subscription_periods_v2(id,subscription_id,previous_period_id,starts_on,ends_on) values(p_period,p_subscription,p_previous,p_start,p_end);
 insert into jc_private.subscription_events_v2(subscription_id,period_id,kind,actor_id) values(p_subscription,p_period,'renewed',actor);
 return p_period;
end $$;

revoke all on function jc_private.create_manual_v2(uuid,uuid,uuid,text,date,date),jc_private.activate_period_v2(uuid),jc_private.renew_manual_v2(uuid,uuid,uuid,date,date) from public,anon,authenticated;
grant execute on function jc_private.create_manual_v2(uuid,uuid,uuid,text,date,date),jc_private.activate_period_v2(uuid),jc_private.renew_manual_v2(uuid,uuid,uuid,date,date) to authenticated;
create function public.jc_create_manual_v2(p_id uuid,p_period uuid,p_customer uuid,p_label text,p_start date,p_end date)
returns uuid language sql security invoker set search_path='' as $$select jc_private.create_manual_v2(p_id,p_period,p_customer,p_label,p_start,p_end)$$;
create function public.jc_activate_period_v2(p_period uuid)
returns uuid language sql security invoker set search_path='' as $$select jc_private.activate_period_v2(p_period)$$;
create function public.jc_renew_manual_v2(p_subscription uuid,p_previous uuid,p_period uuid,p_start date,p_end date)
returns uuid language sql security invoker set search_path='' as $$select jc_private.renew_manual_v2(p_subscription,p_previous,p_period,p_start,p_end)$$;
revoke all on function public.jc_create_manual_v2(uuid,uuid,uuid,text,date,date),public.jc_activate_period_v2(uuid),public.jc_renew_manual_v2(uuid,uuid,uuid,date,date) from public,anon,authenticated;
grant execute on function public.jc_create_manual_v2(uuid,uuid,uuid,text,date,date),public.jc_activate_period_v2(uuid),public.jc_renew_manual_v2(uuid,uuid,uuid,date,date) to authenticated;
-- P0-B closure candidate. Apply after schema and operations candidates.
-- No placeholder phone: empty string denotes a contact not supplied, preserving text API compatibility.
alter table public.jc_customers drop constraint jc_customers_phone_check;
alter table public.jc_customers add constraint jc_customers_phone_check
 check(phone='' or phone ~ '^[+][1-9][0-9]{7,14}$');
-- Keep the existing customer creation contract unchanged for Store-linked workflows.
create or replace function jc_private.jc_create_customer(p_name text,p_phone text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if coalesce(jc_private.staff_role(),'') not in ('owner','operator') then raise exception 'Access denied' using errcode='42501';end if;
 if p_phone is null or trim(p_phone) !~ '^[+][1-9][0-9]{7,14}$' then raise exception 'Invalid phone' using errcode='23514';end if;
 insert into public.jc_customers(name,phone,created_by) values(trim(p_name),trim(p_phone),auth.uid()) returning id into v_id;
 insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'customer.created',v_id);
 return v_id;
end $$;
-- New owner-only path, with idempotency; no matching or merging by name.
create function jc_private.create_customer_v2(p_id uuid,p_name text,p_phone text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); c public.jc_customers%rowtype; normalized_phone text:=coalesce(trim(p_phone),'');
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 100 or (normalized_phone<>'' and normalized_phone !~ '^[+][1-9][0-9]{7,14}$') then raise exception 'Invalid contact';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,1));
 select * into c from public.jc_customers where id=p_id;
 if found then
  if c.created_by<>actor or c.name<>trim(p_name) or c.phone<>normalized_phone then raise exception 'Request already used';end if;
  return p_id;
 end if;
 insert into public.jc_customers(id,name,phone,created_by) values(p_id,trim(p_name),normalized_phone,actor);
 insert into public.jc_audit(actor,action,entity_id) values(actor,'customer.created',p_id);
 return p_id;
end $$;
revoke all on function jc_private.create_customer_v2(uuid,text,text) from public,anon,authenticated;
grant execute on function jc_private.create_customer_v2(uuid,text,text) to authenticated;
create function public.jc_create_customer_v2(p_id uuid,p_name text,p_phone text)
returns uuid language sql security invoker set search_path='' as $$select jc_private.create_customer_v2(p_id,p_name,p_phone)$$;
revoke all on function public.jc_create_customer_v2(uuid,text,text) from public,anon,authenticated;
grant execute on function public.jc_create_customer_v2(uuid,text,text) to authenticated;
-- A 365-day plan is not necessarily 12 calendar months.
alter table jc_private.plans_v2 alter column months drop not null;
alter table jc_private.plans_v2 add column days integer check(days between 1 and 730);
alter table jc_private.plans_v2 add constraint plans_v2_duration_check check((months is not null) <> (days is not null));
-- Only retirement is allowed in an existing plan version; publish a new version to change a price.
create function jc_private.guard_plan_v2() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'Plan versions are immutable';end if;
 if (to_jsonb(new)-'active') is distinct from (to_jsonb(old)-'active') then raise exception 'Plan versions are immutable';end if;
 return new;
end $$;
revoke all on function jc_private.guard_plan_v2() from public,anon,authenticated;
create trigger guard_plan_v2 before update or delete on jc_private.plans_v2 for each row execute function jc_private.guard_plan_v2();
create function jc_private.guard_history_v2() returns trigger language plpgsql security invoker set search_path='' as $$
begin raise exception 'History is append-only';end $$;
revoke all on function jc_private.guard_history_v2() from public,anon,authenticated;
create trigger guard_events_v2 before update or delete on jc_private.subscription_events_v2 for each row execute function jc_private.guard_history_v2();
create trigger guard_import_v2 before update or delete on jc_private.subscription_import_ledger_v2 for each row execute function jc_private.guard_history_v2();
-- The existing validation trigger locks the subscription. Updating a revision as well
-- makes conflicting transactions fail under repeatable read instead of using stale snapshots.
alter table jc_private.subscriptions_v2 add column period_revision bigint not null default 0;
create function jc_private.serialize_period_v2() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'Periods cannot be deleted';end if;
 if tg_op='UPDATE' and old.activation_state='activated' and (new.activated_at is distinct from old.activated_at or new.activated_by is distinct from old.activated_by or new.activation_state='pending') then raise exception 'Activation history is immutable';end if;
 if tg_op='UPDATE' and old.activation_state='cancelled' and new is distinct from old then raise exception 'Cancelled period is immutable';end if;
 update jc_private.subscriptions_v2 set period_revision=period_revision+1 where id=new.subscription_id;
 return new;
end $$;
revoke all on function jc_private.serialize_period_v2() from public,anon,authenticated;
create trigger a_serialize_period_v2 before insert or update or delete on jc_private.subscription_periods_v2 for each row execute function jc_private.serialize_period_v2();
-- P0-B canonical financial/contact relations, no payment processing or automatic reminders.
-- Store payments remain authoritative; store events only reference the existing verified receipt.
create table jc_private.payment_events_v2 (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references public.jc_customers(id),
 store_payment_id uuid unique references public.jc_payments(id),
 manual_amount_xof integer check(manual_amount_xof>0),
 manual_method text check(manual_method in ('wave','orange','moov','mtn','cash','card','other')),
 manual_reference text check(length(trim(manual_reference)) between 1 and 120),
 verified_by uuid not null references auth.users(id),
 verified_at timestamptz not null default now(),
 allocation_revision bigint not null default 0,
 check((store_payment_id is not null and manual_amount_xof is null and manual_method is null and manual_reference is null)
 or (store_payment_id is null and manual_amount_xof is not null and manual_method is not null and manual_reference is not null)),
 unique(manual_method,manual_reference)
);
create table jc_private.payment_allocations_v2 (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references jc_private.payment_events_v2(id),
 period_id uuid not null references jc_private.subscription_periods_v2(id),
 amount_xof integer not null check(amount_xof>0),
 allocated_at timestamptz not null default now(),
 allocated_by uuid not null references auth.users(id),
 unique(event_id,period_id)
);
create index payment_allocations_v2_period_idx on jc_private.payment_allocations_v2(period_id);
create table jc_private.contact_preferences_v2 (
 customer_id uuid primary key references public.jc_customers(id),
 channel text not null default 'none' check(channel in ('none','whatsapp','sms','email')),
 email text check(length(trim(email)) between 3 and 254 and strpos(email,'@')>1),
 reminder_opt_in boolean not null default false,
 consent_at timestamptz,
 updated_at timestamptz not null default now(),
 check(not reminder_opt_in or (channel<>'none' and consent_at is not null)),
 check(channel<>'email' or email is not null)
);
alter table jc_private.subscriptions_v2 add column assigned_email text not null default '' check(length(assigned_email)<=254);
alter table jc_private.subscriptions_v2 add column note text not null default '' check(length(note)<=4000);
do $$declare t text;begin
 foreach t in array array['payment_events_v2','payment_allocations_v2','contact_preferences_v2'] loop
 execute format('alter table jc_private.%I enable row level security',t);
 execute format('revoke all on table jc_private.%I from public,anon,authenticated',t);
 end loop;
end$$;
create function jc_private.guard_payment_event_v2() returns trigger language plpgsql security invoker set search_path='' as $$
declare receipt_customer uuid;
begin
 if tg_op='DELETE' then raise exception 'Payment history is append-only';end if;
 if tg_op='UPDATE' then
 if (to_jsonb(new)-'allocation_revision') is distinct from (to_jsonb(old)-'allocation_revision') then raise exception 'Payment history is append-only';end if;
 return new;
 end if;
 if new.store_payment_id is not null then
 select o.customer_id into strict receipt_customer from public.jc_payments p join public.jc_orders o on o.id=p.order_id where p.id=new.store_payment_id;
 if receipt_customer<>new.customer_id then raise exception 'Payment/customer mismatch';end if;
 end if;
 return new;
end$$;
revoke all on function jc_private.guard_payment_event_v2() from public,anon,authenticated;
create trigger guard_payment_event_v2 before insert or update or delete on jc_private.payment_events_v2 for each row execute function jc_private.guard_payment_event_v2();
create function jc_private.validate_allocation_v2() returns trigger language plpgsql security invoker set search_path='' as $$
declare e jc_private.payment_events_v2%rowtype; c uuid; item uuid; period_order uuid; receipt_order uuid; available bigint; allocated bigint;
begin
 update jc_private.payment_events_v2 set allocation_revision=allocation_revision+1 where id=new.event_id returning * into e;
 if not found then raise exception 'Payment not found';end if;
 select s.customer_id,p.order_item_id into strict c,item from jc_private.subscription_periods_v2 p join jc_private.subscriptions_v2 s on s.id=p.subscription_id where p.id=new.period_id;
 if c<>e.customer_id then raise exception 'Payment/customer mismatch';end if;
 if e.store_payment_id is not null then
 select amount,order_id into strict available,receipt_order from public.jc_payments where id=e.store_payment_id;
 select order_id into period_order from public.jc_order_items where id=item;
 if period_order is distinct from receipt_order then raise exception 'Payment/order mismatch';end if;
 else
 if item is not null then raise exception 'Store period requires Store receipt';end if;
 available:=e.manual_amount_xof;
 end if;
 select coalesce(sum(amount_xof),0) into allocated from jc_private.payment_allocations_v2 where event_id=e.id;
 if allocated+new.amount_xof>available then raise exception 'Allocation exceeds verified amount';end if;
 return new;
end$$;
revoke all on function jc_private.validate_allocation_v2() from public,anon,authenticated;
create trigger validate_allocation_v2 before insert on jc_private.payment_allocations_v2 for each row execute function jc_private.validate_allocation_v2();
create trigger guard_allocations_v2 before update or delete on jc_private.payment_allocations_v2 for each row execute function jc_private.guard_history_v2();
-- No public write API yet: P1 must reconcile manual receipts against existing Store
-- receipts, handle reversals/refunds, and prevent double counting in consolidated totals.
