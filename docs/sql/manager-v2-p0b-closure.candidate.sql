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
