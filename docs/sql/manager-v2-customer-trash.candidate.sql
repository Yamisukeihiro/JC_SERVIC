-- Candidate migration: separate client archiving from trash (corbeille) and permanent deletion.
-- Owner-only execution, preserving Store history and subscription referential integrity.

alter table public.jc_customers
  add column if not exists trashed_at timestamptz,
  add column if not exists trash_from text check (trash_from in ('active', 'archived'));

create index if not exists jc_customers_trashed_at_idx
  on public.jc_customers (trashed_at)
  where trashed_at is not null;

create or replace function public.jc_manage_customer_removal_v2(
  p_id uuid,
  p_action text,
  p_confirm text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_customer public.jc_customers%rowtype;
  v_has_open_subs boolean := false;
  v_has_any_subs boolean := false;
  v_has_store_orders boolean := false;
begin
  if public.jc_my_role() <> 'owner' then
    raise exception 'Owner role required' using errcode = '42501';
  end if;

  if p_action not in ('trash', 'restore', 'purge') then
    raise exception 'Unsupported customer removal action' using errcode = '22023';
  end if;

  select * into v_customer
  from public.jc_customers
  where id = p_id
  for update;

  if not found then
    raise exception 'Customer not found' using errcode = 'P0002';
  end if;

  if to_regclass('public.jc_orders') is not null then
    execute 'select exists(select 1 from public.jc_orders where customer_id = $1)'
      into v_has_store_orders
      using p_id;
  end if;

  if to_regclass('public.jc_v2_subscriptions') is not null then
    execute 'select exists(select 1 from public.jc_v2_subscriptions where customer_id = $1 and state not in (''archived'', ''trash''))'
      into v_has_open_subs
      using p_id;
    execute 'select exists(select 1 from public.jc_v2_subscriptions where customer_id = $1)'
      into v_has_any_subs
      using p_id;
  end if;

  if p_action = 'trash' then
    if v_customer.trashed_at is not null then
      return p_id;
    end if;
    if v_has_open_subs then
      raise exception 'Archive subscriptions first' using errcode = 'JC001';
    end if;
    if v_has_store_orders then
      raise exception 'Store history prevents customer removal' using errcode = 'JC001';
    end if;

    update public.jc_customers
    set
      trash_from = case when archived_at is not null then 'archived' else 'active' end,
      trashed_at = now()
    where id = p_id;
    return p_id;
  end if;

  if p_action = 'restore' then
    if v_customer.trashed_at is null then
      return p_id;
    end if;

    update public.jc_customers
    set
      trashed_at = null,
      archived_at = case
        when trash_from = 'archived' then coalesce(archived_at, now())
        else null
      end,
      trash_from = null
    where id = p_id;
    return p_id;
  end if;

  -- Permanent deletion (purge)
  if v_customer.trashed_at is null then
    raise exception 'Customer must be in trash before purge' using errcode = 'JC001';
  end if;
  if coalesce(p_confirm, '') <> 'SUPPRIMER' then
    raise exception 'Invalid confirmation' using errcode = '22023';
  end if;
  if v_has_any_subs then
    raise exception 'Customer has subscriptions' using errcode = '23503';
  end if;
  if v_has_store_orders then
    raise exception 'Store history prevents customer removal' using errcode = '23503';
  end if;

  delete from public.jc_customers where id = p_id;
  return p_id;
end;
$$;

revoke all on function public.jc_manage_customer_removal_v2(uuid, text, text) from public;
grant execute on function public.jc_manage_customer_removal_v2(uuid, text, text) to authenticated;
