-- Candidate SQL migration: Supplier Email Accounts Registry & 1-Click Account Migration
-- Target: public.jc_email_accounts, public.jc_v2_subscriptions
-- Owner-only RPCs:
--   public.jc_list_email_accounts_v2
--   public.jc_upsert_email_account_v2
--   public.jc_delete_email_account_v2
--   public.jc_migrate_email_account_v2

create table if not exists public.jc_email_accounts (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  service_family text not null,
  capacity integer not null default 5 check (capacity between 1 and 50),
  supplier_expires_on date,
  monthly_cost_xof integer check (monthly_cost_xof is null or monthly_cost_xof >= 0),
  status text not null default 'active' check (status in ('active', 'reserve', 'replace', 'retired')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists jc_email_accounts_email_service_uniq
  on public.jc_email_accounts (lower(btrim(email)), lower(btrim(service_family)));

alter table public.jc_email_accounts enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
     where schemaname = 'public'
       and tablename = 'jc_email_accounts'
       and policyname = 'jc_email_accounts_owner_all'
  ) then
    create policy jc_email_accounts_owner_all
      on public.jc_email_accounts
      for all
      to authenticated
      using (coalesce(public.jc_my_role(), '') = 'owner')
      with check (coalesce(public.jc_my_role(), '') = 'owner');
  end if;
end $$;

create or replace function public.jc_list_email_accounts_v2()
returns setof public.jc_email_accounts
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(public.jc_my_role(), '') <> 'owner' then
    raise exception 'Owner role required' using errcode = '42501';
  end if;

  return query
    select *
      from public.jc_email_accounts
     order by
       case status
         when 'replace' then 0
         when 'active' then 1
         when 'reserve' then 2
         else 3
       end,
       lower(email);
end;
$$;

create or replace function public.jc_upsert_email_account_v2(
  p_id uuid default null,
  p_email text default '',
  p_service_family text default '',
  p_capacity integer default 5,
  p_supplier_expires_on date default null,
  p_monthly_cost_xof integer default null,
  p_status text default 'active',
  p_notes text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_service text := btrim(coalesce(p_service_family, ''));
  v_status text := coalesce(nullif(btrim(p_status), ''), 'active');
begin
  if coalesce(public.jc_my_role(), '') <> 'owner' then
    raise exception 'Owner role required' using errcode = '42501';
  end if;

  if v_email = '' or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or v_service = '' then
    raise exception 'Invalid email or service family' using errcode = '22023';
  end if;

  if p_capacity is null or p_capacity < 1 or p_capacity > 50 then
    raise exception 'Invalid capacity' using errcode = '22023';
  end if;

  if v_status not in ('active', 'reserve', 'replace', 'retired') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  if p_id is not null then
    update public.jc_email_accounts
       set email = v_email,
           service_family = v_service,
           capacity = p_capacity,
           supplier_expires_on = p_supplier_expires_on,
           monthly_cost_xof = p_monthly_cost_xof,
           status = v_status,
           notes = left(btrim(coalesce(p_notes, '')), 1000),
           updated_at = now()
     where id = p_id
     returning id into v_id;

    if v_id is not null then
      return v_id;
    end if;
  end if;

  insert into public.jc_email_accounts (
    email,
    service_family,
    capacity,
    supplier_expires_on,
    monthly_cost_xof,
    status,
    notes
  )
  values (
    v_email,
    v_service,
    p_capacity,
    p_supplier_expires_on,
    p_monthly_cost_xof,
    v_status,
    left(btrim(coalesce(p_notes, '')), 1000)
  )
  on conflict (lower(btrim(email)), lower(btrim(service_family)))
  do update set
    capacity = excluded.capacity,
    supplier_expires_on = excluded.supplier_expires_on,
    monthly_cost_xof = excluded.monthly_cost_xof,
    status = excluded.status,
    notes = excluded.notes,
    updated_at = now()
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.jc_delete_email_account_v2(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.jc_email_accounts%rowtype;
  v_in_use boolean;
begin
  if coalesce(public.jc_my_role(), '') <> 'owner' then
    raise exception 'Owner role required' using errcode = '42501';
  end if;

  select * into v_row from public.jc_email_accounts where id = p_id for update;
  if not found then
    raise exception 'Email account not found' using errcode = 'P0002';
  end if;

  select exists (
    select 1
      from public.jc_v2_subscriptions
     where state = 'open'
       and lower(btrim(coalesce(assigned_email, ''))) = lower(btrim(v_row.email))
  ) into v_in_use;

  if v_in_use then
    raise exception 'Account still has open subscriptions' using errcode = 'JC001';
  end if;

  delete from public.jc_email_accounts where id = p_id;
  return p_id;
end;
$$;

create or replace function public.jc_migrate_email_account_v2(
  p_source_email text,
  p_target_email text,
  p_service_family text,
  p_subscription_ids uuid[],
  p_old_status text default 'retired'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_source text := lower(btrim(coalesce(p_source_email, '')));
  v_target text := lower(btrim(coalesce(p_target_email, '')));
  v_service text := btrim(coalesce(p_service_family, ''));
  v_old_status text := coalesce(nullif(btrim(p_old_status), ''), 'retired');
  v_count integer := 0;
begin
  if coalesce(public.jc_my_role(), '') <> 'owner' then
    raise exception 'Owner role required' using errcode = '42501';
  end if;

  if v_source = '' or v_target = '' or v_source = v_target or v_target !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Invalid source or target email' using errcode = '22023';
  end if;

  if p_subscription_ids is null or cardinality(p_subscription_ids) = 0 then
    raise exception 'No subscriptions selected for migration' using errcode = '22023';
  end if;

  if v_old_status not in ('replace', 'retired') then
    v_old_status := 'retired';
  end if;

  update public.jc_v2_subscriptions
     set assigned_email = v_target
   where id = any(p_subscription_ids)
     and state = 'open'
     and lower(btrim(coalesce(assigned_email, ''))) = v_source;

  get diagnostics v_count = row_count;

  -- Mark source account status in registry if present (or record it as retired/replace)
  update public.jc_email_accounts
     set status = v_old_status,
         updated_at = now()
   where lower(btrim(email)) = v_source
     and (v_service = '' or lower(btrim(service_family)) = lower(v_service));

  -- Ensure target account is marked active in registry
  if v_service <> '' then
    insert into public.jc_email_accounts (email, service_family, status)
    values (v_target, v_service, 'active')
    on conflict (lower(btrim(email)), lower(btrim(service_family)))
    do update set status = 'active', updated_at = now();
  end if;

  return jsonb_build_object(
    'migrated_count', v_count,
    'source_email', v_source,
    'target_email', v_target
  );
end;
$$;

revoke all on function public.jc_list_email_accounts_v2() from public;
grant execute on function public.jc_list_email_accounts_v2() to authenticated;

revoke all on function public.jc_upsert_email_account_v2(uuid, text, text, integer, date, integer, text, text) from public;
grant execute on function public.jc_upsert_email_account_v2(uuid, text, text, integer, date, integer, text, text) to authenticated;

revoke all on function public.jc_delete_email_account_v2(uuid) from public;
grant execute on function public.jc_delete_email_account_v2(uuid) to authenticated;

revoke all on function public.jc_migrate_email_account_v2(text, text, text, uuid[], text) from public;
grant execute on function public.jc_migrate_email_account_v2(text, text, text, uuid[], text) to authenticated;
