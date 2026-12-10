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
