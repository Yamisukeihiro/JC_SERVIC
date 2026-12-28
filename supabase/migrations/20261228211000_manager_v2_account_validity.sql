-- Optional, exclusive supplier end date, keyed like capacity. It never edits client periods.
create table jc_private.account_validity_v2 (
  account_key text primary key,
  expires_on date not null check (expires_on between date '2000-01-01' and date '2102-12-31')
);
alter table jc_private.account_validity_v2 enable row level security;
revoke all on jc_private.account_validity_v2 from public,anon,authenticated;

-- Keep the existing RPC and pagination. Only the owner's accounts view receives this date.
create or replace function jc_private.subscription_tracking_v2(p_view text,p_offset integer)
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
          'account_key',k.account_key,'capacity',cap.capacity,'supplier_expires_on',v.expires_on)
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
  left join jc_private.account_validity_v2 v on p_view='accounts' and v.account_key=k.account_key
  left join jc_private.contact_days_v2 contact on p_view='followups'
    and contact.period_id=(r.item->>'period_id')::uuid and contact.contact_day=(page->>'today')::date;
  return jsonb_set(page,'{rows}',items);
end $$;
revoke all on function jc_private.subscription_tracking_v2(text,integer) from public,anon;
grant execute on function jc_private.subscription_tracking_v2(text,integer) to authenticated;

-- A renewal reuses the stored service and account. A reassignment overrides just the email.
-- New subscriptions and changes of service look up the same canonical key before saving.
create function jc_private.account_expiry_v2(p_id uuid,p_email text,p_product text,p_label text)
returns date language plpgsql stable security definer set search_path='' as $$
declare
  k text;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_id is not null then
    select jc_private.seat_key_v2(coalesce(p_email,s.assigned_email),svc.product_id,s.historical_label)
      into k from jc_private.subscriptions_v2 s
      left join jc_private.services_v2 svc on svc.id=s.service_id
      where s.id=p_id and s.state in ('open','suspended');
  else
    k:=jc_private.seat_key_v2(p_email,p_product,p_label);
  end if;
  return (select expires_on from jc_private.account_validity_v2 where account_key=k);
end $$;

create function jc_private.set_account_expiry_v2(p_id uuid,p_key text,p_old date,p_expiry date)
returns date language plpgsql security definer set search_path='' as $$
declare
  k text;
  previous date;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_expiry is not null and p_expiry not between date '2000-01-01' and date '2102-12-31' then
    raise exception 'Unsupported date' using errcode='22023';
  end if;
  select jc_private.seat_key_v2(s.assigned_email,svc.product_id,s.historical_label) into k
    from jc_private.subscriptions_v2 s left join jc_private.services_v2 svc on svc.id=s.service_id
    where s.id=p_id and s.state='open' and exists (
      select 1 from jc_private.subscription_periods_v2 p where p.subscription_id=s.id
        and p.activation_state<>'cancelled' and p.ends_on>(now() at time zone 'UTC')::date
    ) for update of s;
  if k is null or k is distinct from p_key then
    raise exception 'Refresh account' using errcode='40001';
  end if;
  -- Serialize even the very first save made from two different membership rows.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(k,60));
  select expires_on into previous from jc_private.account_validity_v2 where account_key=k;
  if previous is not distinct from p_expiry then return previous; end if;
  if previous is distinct from p_old then raise exception 'Refresh validity' using errcode='40001'; end if;
  if p_expiry is null then
    delete from jc_private.account_validity_v2 where account_key=k;
  else
    insert into jc_private.account_validity_v2(account_key,expires_on) values(k,p_expiry)
      on conflict(account_key) do update set expires_on=excluded.expires_on;
  end if;
  return p_expiry;
end $$;

create function public.jc_account_expiry_v2(p_id uuid,p_email text,p_product text,p_label text)
returns date language sql stable security invoker set search_path='' as $$
  select jc_private.account_expiry_v2(p_id,p_email,p_product,p_label)
$$;
create function public.jc_set_account_expiry_v2(p_id uuid,p_key text,p_old date,p_expiry date)
returns date language sql security invoker set search_path='' as $$
  select jc_private.set_account_expiry_v2(p_id,p_key,p_old,p_expiry)
$$;
revoke all on function jc_private.account_expiry_v2(uuid,text,text,text),public.jc_account_expiry_v2(uuid,text,text,text),
  jc_private.set_account_expiry_v2(uuid,text,date,date),public.jc_set_account_expiry_v2(uuid,text,date,date)
  from public,anon,authenticated;
grant execute on function jc_private.account_expiry_v2(uuid,text,text,text),public.jc_account_expiry_v2(uuid,text,text,text),
  jc_private.set_account_expiry_v2(uuid,text,date,date),public.jc_set_account_expiry_v2(uuid,text,date,date)
  to authenticated;
