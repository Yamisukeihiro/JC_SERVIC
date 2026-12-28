-- JC Manager V6. Existing register and historical periods remain readable unchanged.
create table jc_private.contact_days_v2 (
  period_id uuid not null references jc_private.subscription_periods_v2(id),
  contact_day date not null,
  confirmed_at timestamptz not null default now(),
  primary key(period_id, contact_day)
);
create table jc_private.account_capacities_v2 (
  account_key text primary key,
  capacity integer not null check (capacity between 1 and 50)
);
alter table jc_private.contact_days_v2 enable row level security;
alter table jc_private.account_capacities_v2 enable row level security;
revoke all on jc_private.contact_days_v2, jc_private.account_capacities_v2 from public,anon,authenticated;

-- Identify the account by email and service, never by duration or price.
create function jc_private.seat_key_v2(email text, product text, label text)
returns text language sql immutable security invoker set search_path='' as $$
  select nullif(lower(btrim(email)),'') || '::' ||
    lower(coalesce(nullif(btrim(product),''),btrim(regexp_replace(label,'[[:space:]]+[—–-][[:space:]]+.*$',''))))
$$;
revoke all on function jc_private.seat_key_v2(text,text,text) from public,anon,authenticated;

-- Enrich one register page. Account details stay out of ordinary lists and WhatsApp.
create function jc_private.subscription_tracking_v2(p_view text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  page jsonb;
  items jsonb;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_view is null or p_view not in ('accounts','followups','calendar') then
    raise exception 'Invalid view' using errcode='22023';
  end if;
  page:=jc_private.list_subscriptions_v2('','all',p_offset,null);
  select coalesce(jsonb_agg(
    r.item || jsonb_build_object(
      'latest_period_id',last_live.id,'latest_starts_on',last_live.starts_on,
      'latest_ends_on',last_live.ends_on,'latest_activation_state',last_live.activation_state,
      'formula_label',plan.label,'latest_catalogue_price',plan.price_xof,
      'product_id',svc.product_id
    ) || case
      when p_view='accounts' and r.item->>'status' in ('active','due_soon','pending_activation','planned')
        then jsonb_build_object('assigned_email',s.assigned_email,'note',s.note,
          'account_key',k.account_key,'capacity',cap.capacity)
      when p_view='followups' then jsonb_build_object('handled_today',contact.period_id is not null)
      else '{}'::jsonb end order by r.ord
    ),'[]'::jsonb) into items
  from jsonb_array_elements(page->'rows') with ordinality r(item,ord)
  join jc_private.subscriptions_v2 s on s.id=(r.item->>'id')::uuid
  left join jc_private.services_v2 svc on svc.id=s.service_id
  left join lateral (
    select p.* from jc_private.subscription_periods_v2 p where p.subscription_id=s.id
      and p.activation_state<>'cancelled' order by p.ends_on desc,p.id limit 1
  ) last_live on true
  left join jc_private.plans_v2 plan on plan.id=last_live.plan_id
  cross join lateral (select jc_private.seat_key_v2(s.assigned_email,svc.product_id,s.historical_label) account_key) k
  left join jc_private.account_capacities_v2 cap on p_view='accounts' and cap.account_key=k.account_key
  left join jc_private.contact_days_v2 contact on p_view='followups'
    and contact.period_id=(r.item->>'period_id')::uuid and contact.contact_day=(page->>'today')::date;
  return jsonb_set(page,'{rows}',items);
end $$;

create function jc_private.set_contact_day_v2(p_id uuid,p_period uuid,p_day date,p_done boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  d date:=(now() at time zone 'UTC')::date;
  period jc_private.subscription_periods_v2%rowtype;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  perform 1 from jc_private.subscriptions_v2 where id=p_id and state='open' for update;
  if not found or p_day is distinct from d or p_done is null then
    raise exception 'Refresh contacts' using errcode='40001';
  end if;
  select * into period from jc_private.subscription_periods_v2
   where subscription_id=p_id and activation_state<>'cancelled' order by ends_on desc,id limit 1;
  if not found or p_period is distinct from period.id or period.starts_on>d or
      (period.activation_state='pending' and period.ends_on<=d) then
    raise exception 'Period changed' using errcode='40001';
  end if;
  if p_done then
    insert into jc_private.contact_days_v2(period_id,contact_day) values(p_period,d)
      on conflict(period_id,contact_day) do nothing;
  else
    delete from jc_private.contact_days_v2 where period_id=p_period and contact_day=d;
  end if;
  return p_done;
end $$;

create function jc_private.set_account_capacity_v2(p_id uuid,p_key text,p_old integer,p_capacity integer)
returns integer language plpgsql security definer set search_path='' as $$
declare
  k text;
  previous integer;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_capacity is null or p_capacity not between 1 and 50 then
    raise exception 'Invalid capacity' using errcode='22023';
  end if;
  select jc_private.seat_key_v2(s.assigned_email,svc.product_id,s.historical_label) into k
    from jc_private.subscriptions_v2 s left join jc_private.services_v2 svc on svc.id=s.service_id
    where s.id=p_id and s.state='open' for update of s;
  if k is null or k is distinct from p_key then
    raise exception 'Account changed' using errcode='40001';
  end if;
  -- Two different members may change the same account concurrently, including its first save.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(k,60));
  select capacity into previous from jc_private.account_capacities_v2 where account_key=k;
  if previous=p_capacity then return previous;end if;
  if previous is distinct from p_old then raise exception 'Capacity changed' using errcode='40001';end if;
  insert into jc_private.account_capacities_v2(account_key,capacity) values(k,p_capacity)
    on conflict(account_key) do update set capacity=excluded.capacity;
  return p_capacity;
end $$;

-- One replacement per original. A retry after a lost response returns the same replacement.
alter table jc_private.subscriptions_v2 add column replaces_id uuid unique references jc_private.subscriptions_v2(id);

create function jc_private.change_offer_v2(
  p_id uuid,p_previous uuid,p_new_id uuid,p_period uuid,p_label text,p_start date,p_end date,
  p_product text,p_duration text,p_expected_price integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  original jc_private.subscriptions_v2%rowtype;
  previous jc_private.subscription_periods_v2%rowtype;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  select * into strict original from jc_private.subscriptions_v2 where id=p_id for update;
  if original.state='archived' and exists(
    select 1 from jc_private.subscriptions_v2 s join jc_private.subscription_periods_v2 p on p.subscription_id=s.id
    where s.replaces_id=p_id and s.id=p_new_id and p.id=p_period
  ) then return p_new_id;end if;
  if original.state not in ('open','suspended') or p_new_id is null or p_period is null then
    raise exception 'Subscription changed' using errcode='40001';
  end if;
  select * into previous from jc_private.subscription_periods_v2
    where subscription_id=p_id and activation_state<>'cancelled' order by ends_on desc,id limit 1;
  if not found or previous.id is distinct from p_previous then
    raise exception 'Period changed' using errcode='40001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_new_id::text,0));
  if exists(select 1 from jc_private.subscriptions_v2 where id=p_new_id) then
    raise exception 'Replacement already exists' using errcode='40001';
  end if;
  perform jc_private.create_subscription_v2(p_new_id,p_period,original.customer_id,p_label,p_start,p_end,
    p_product,p_duration,p_expected_price,original.assigned_email,original.note);
  update jc_private.subscriptions_v2 set replaces_id=p_id where id=p_new_id;
  if previous.activation_state='activated' then perform jc_private.activate_period_v2(p_period); end if;
  if original.state='suspended' then perform jc_private.set_suspended_v2(p_new_id,true); end if;
  perform jc_private.archive_subscription_v2(p_id);
  return p_new_id;
end $$;

create function public.jc_subscription_tracking_v2(p_view text,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jc_private.subscription_tracking_v2(p_view,p_offset)
$$;
revoke all on function jc_private.subscription_tracking_v2(text,integer), public.jc_subscription_tracking_v2(text,integer) from public,anon,authenticated;
grant execute on function jc_private.subscription_tracking_v2(text,integer), public.jc_subscription_tracking_v2(text,integer) to authenticated;

create function public.jc_set_contact_day_v2(p_id uuid,p_period uuid,p_day date,p_done boolean)
returns boolean language sql security invoker set search_path='' as $$
  select jc_private.set_contact_day_v2(p_id,p_period,p_day,p_done)
$$;
revoke all on function jc_private.set_contact_day_v2(uuid,uuid,date,boolean), public.jc_set_contact_day_v2(uuid,uuid,date,boolean) from public,anon,authenticated;
grant execute on function jc_private.set_contact_day_v2(uuid,uuid,date,boolean), public.jc_set_contact_day_v2(uuid,uuid,date,boolean) to authenticated;

create function public.jc_set_account_capacity_v2(p_id uuid,p_key text,p_old integer,p_capacity integer)
returns integer language sql security invoker set search_path='' as $$
  select jc_private.set_account_capacity_v2(p_id,p_key,p_old,p_capacity)
$$;
revoke all on function jc_private.set_account_capacity_v2(uuid,text,integer,integer), public.jc_set_account_capacity_v2(uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function jc_private.set_account_capacity_v2(uuid,text,integer,integer), public.jc_set_account_capacity_v2(uuid,text,integer,integer) to authenticated;

create function public.jc_change_offer_v2(p_id uuid,p_previous uuid,p_new_id uuid,p_period uuid,p_label text,p_start date,p_end date,p_product text,p_duration text,p_expected_price integer)
returns uuid language sql security invoker set search_path='' as $$
  select jc_private.change_offer_v2(p_id,p_previous,p_new_id,p_period,p_label,p_start,p_end,p_product,p_duration,p_expected_price)
$$;
revoke all on function jc_private.change_offer_v2(uuid,uuid,uuid,uuid,text,date,date,text,text,integer), public.jc_change_offer_v2(uuid,uuid,uuid,uuid,text,date,date,text,text,integer) from public,anon,authenticated;
grant execute on function jc_private.change_offer_v2(uuid,uuid,uuid,uuid,text,date,date,text,text,integer), public.jc_change_offer_v2(uuid,uuid,uuid,uuid,text,date,date,text,text,integer) to authenticated;
