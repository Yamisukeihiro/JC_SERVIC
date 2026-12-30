-- Optional supplier expiry reminders. No writes to customer records, no new sender or cron.
-- Old devices start with no supplier schedule. All three categories share one daily delivery.
alter table jc_private.push_devices_v2
  add column supplier_days integer[] not null default '{}' check (
    cardinality(supplier_days)<=4 and coalesce(array_ndims(supplier_days),1)=1
    and supplier_days <@ array[0,1,3,7] and array_position(supplier_days,null) is null),
  drop constraint push_devices_v2_check,
  add constraint push_devices_v2_has_schedule check (
    cardinality(start_days)+cardinality(offsets_days)+cardinality(supplier_days)>0);

-- Use the account key, never just the email. Count a renewal only once.
-- Include empty active/reserve accounts in the directory, not abandoned validity records.
create function jc_private.scheduled_suppliers_v2(p_day date,p_days integer[])
returns table(account_key text,email text,service_family text,expires_on date,committed_count bigint,days_left integer)
language sql stable security invoker set search_path='' as $$
  with due as (
    select v.account_key,v.expires_on
    from jc_private.account_validity_v2 v
    where v.expires_on-p_day=any(p_days)
  ), seats as (
    select d.account_key, count(*) as n,
      min(lower(trim(s.assigned_email))) as address,
      min(trim(regexp_replace(s.historical_label,'[[:space:]]+[—–-][[:space:]]+.*$',''))) as family
    from jc_private.subscriptions_v2 s
    left join jc_private.services_v2 svc on svc.id=s.service_id
    join due d on d.account_key=jc_private.seat_key_v2(s.assigned_email,svc.product_id,s.historical_label)
    where s.state='open' and exists (
      select 1 from jc_private.subscription_periods_v2 p where p.subscription_id=s.id
        and p.activation_state<>'cancelled' and p.ends_on>p_day)
    group by d.account_key
  )
  select d.account_key,coalesce(a.email,s.address),coalesce(a.service_family,s.family),
    d.expires_on,coalesce(s.n,0),d.expires_on-p_day
  from due d left join seats s on s.account_key=d.account_key
  left join jc_private.email_accounts_v2 a on a.account_key=d.account_key
  where a.status is distinct from 'retired' and (s.n>0 or a.status in ('active','reserve'))
$$;
revoke all on function jc_private.scheduled_suppliers_v2(date,integer[]) from public,anon,authenticated;

create or replace function jc_private.push_due_v2(p_clock timestamptz)
returns table(device_id uuid,scheduled boolean,is_test boolean)
language sql stable security invoker set search_path='' as $$
  with clock as (select (p_clock at time zone 'UTC')::date as d,
                   extract(hour from p_clock at time zone 'UTC')::integer as h),
  candidates as (
    select dev.id,dev.hour_utc=c.h and dev.sent_on is distinct from c.d and (
      (cardinality(dev.start_days)>0 and exists (
        select 1 from jc_private.scheduled_starts_v2(c.d,dev.start_days)
      )) or (cardinality(dev.offsets_days)>0 and exists (
      select 1 from jc_private.subscriptions_v2 s
      cross join lateral (
        select p.id,p.starts_on,p.ends_on,p.activation_state
          from jc_private.subscription_periods_v2 p
         where p.subscription_id=s.id and p.activation_state<>'cancelled'
         order by p.ends_on desc,p.id limit 1
      ) latest
      where s.state='open' and latest.activation_state='activated'
        and latest.starts_on<=c.d and (latest.ends_on-c.d)=any(dev.offsets_days)
        and not exists (select 1 from jc_private.contact_days_v2 done
                        where done.period_id=latest.id and done.contact_day=c.d)
    )) or (cardinality(dev.supplier_days)>0 and exists (
        select 1 from jc_private.scheduled_suppliers_v2(c.d,dev.supplier_days)
    ))) as scheduled,
    coalesce(dev.test_requested>p_clock-interval '3 minutes' and
      (dev.test_delivered is null or dev.test_delivered<dev.test_requested),false) as is_test
    from jc_private.push_devices_v2 dev
    join jc_private.manager_access a on a.singleton and a.mode='owner_only' and a.owner_id=dev.owner_id
    join jc_private.staff st on st.user_id=a.owner_id and st.role='owner' and st.enabled
    cross join clock c
    where dev.lease is null or dev.leased_at<p_clock-interval '4 minutes'
  )
  select id,scheduled,is_test from candidates where scheduled or is_test
$$;
revoke all on function jc_private.push_due_v2(timestamptz) from public,anon,authenticated;

create function jc_private.push_device_v3(p_action text,p_endpoint text,p_days integer[],p_hour integer,
  p_start_days integer[],p_supplier_days integer[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  conf jc_private.push_config_v2%rowtype;
  dev jc_private.push_devices_v2%rowtype;
  choices integer[];
  starts integer[];
  suppliers integer[];
begin
  if actor is null or jc_private.staff_role() is distinct from 'owner'
     or not exists (select 1 from jc_private.manager_access a where a.singleton and
        a.mode='owner_only' and a.owner_id=actor) then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_action is null or p_action not in ('status','save','remove','test','starts','suppliers') or
     (p_action<>'status' and nullif(p_endpoint,'') is null) or length(p_endpoint)>1800 then
    raise exception 'Invalid request' using errcode='22023';
  end if;
  select * into strict conf from jc_private.push_config_v2 where singleton;
  if p_action='remove' then
    delete from jc_private.push_devices_v2 where owner_id=actor and endpoint=p_endpoint;
  elsif p_action in ('save','test') then
    if not conf.enabled or conf.public_key is null then raise exception 'Service unavailable'; end if;
    if p_action='save' then
      if p_hour is null or p_hour not between 0 and 23 or p_days is null or
         p_start_days is null or cardinality(p_days)+cardinality(p_start_days)+coalesce(cardinality(p_supplier_days),0)=0
         or cardinality(p_supplier_days)>4 or array_ndims(p_supplier_days)>1
         or array_position(p_supplier_days,null) is not null or not p_supplier_days <@ array[0,1,3,7]
         or cardinality(p_days)>4 or cardinality(p_start_days)>4
         or array_ndims(p_days)>1 or array_ndims(p_start_days)>1
         or array_position(p_days,null) is not null or array_position(p_start_days,null) is not null
         or not p_days <@ array[0,1,3,7] or not p_start_days <@ array[0,1,3,7] then
        raise exception 'Invalid schedule' using errcode='22023';
      end if;
      choices:=array(select distinct v from unnest(p_days) v order by v desc);
      starts:=array(select distinct v from unnest(p_start_days) v order by v desc);
      suppliers:=array(select distinct v from unnest(p_supplier_days) v order by v desc);
      perform 1 from jc_private.manager_access where singleton for update;
      if not exists (select 1 from jc_private.push_devices_v2 where owner_id=actor and endpoint=p_endpoint)
       and (select count(*) from jc_private.push_devices_v2 where owner_id=actor)>=10 then
        raise exception 'Device limit reached' using errcode='54000';
      end if;
      insert into jc_private.push_devices_v2(owner_id,endpoint,offsets_days,hour_utc,start_days,supplier_days)
        values(actor,p_endpoint,choices,p_hour,starts,suppliers)
      on conflict(endpoint) do update set offsets_days=excluded.offsets_days,hour_utc=excluded.hour_utc,
        start_days=excluded.start_days,
        -- Older apps do not supply this field. Keep the choice made on this device.
        supplier_days=case when p_supplier_days is null then push_devices_v2.supplier_days
                           else excluded.supplier_days end
       where push_devices_v2.owner_id=actor;
      if not found then raise exception 'Device unavailable' using errcode='42501';end if;
    else
      update jc_private.push_devices_v2 set test_requested=now() where owner_id=actor and endpoint=p_endpoint
       and (test_requested is null or test_requested<now()-interval '1 minute') and lease is null;
      if not found then raise exception 'Wait before testing' using errcode='55000';end if;
      perform jc_private.push_wake_v2();
    end if;
  end if;
  select * into dev from jc_private.push_devices_v2 where owner_id=actor and endpoint=p_endpoint;
  if p_action='suppliers' then
    if not conf.enabled or dev.id is null or cardinality(dev.supplier_days)=0 then return '[]'::jsonb; end if;
    return coalesce((select jsonb_agg(to_jsonb(q) order by q.expires_on,q.account_key)
      from jc_private.scheduled_suppliers_v2((now() at time zone 'UTC')::date,dev.supplier_days) q),'[]'::jsonb);
  end if;
  if p_action='starts' then
    if not conf.enabled or dev.id is null or cardinality(dev.start_days)=0 then return '[]'::jsonb;end if;
    return coalesce((select jsonb_agg(to_jsonb(q) order by q.starts_on,q.period_id)
      from jc_private.scheduled_starts_v2((now() at time zone 'UTC')::date,dev.start_days) q),'[]'::jsonb);
  end if;
  return jsonb_build_object('key',case when conf.enabled then conf.public_key end,
    'active',dev.id is not null,'days',dev.offsets_days,'hour',dev.hour_utc,'start_days',dev.start_days,
    'supplier_days',dev.supplier_days);
end $$;

-- The legacy five-argument RPC stays unambiguous for installed V6.1–6.5 clients.
create or replace function jc_private.push_device_v2(p_action text,p_endpoint text,p_days integer[],p_hour integer,
  p_start_days integer[] default '{}'::integer[])
returns jsonb language sql security invoker set search_path='' as $$
  select jc_private.push_device_v3(p_action,p_endpoint,p_days,p_hour,p_start_days,null)
$$;

create function public.jc_push_device_v3(p_action text,p_endpoint text,p_days integer[],p_hour integer,
  p_start_days integer[],p_supplier_days integer[])
returns jsonb language sql security invoker set search_path='' as $$
  select jc_private.push_device_v3(p_action,p_endpoint,p_days,p_hour,p_start_days,p_supplier_days)
$$;
revoke all on function jc_private.push_device_v3(text,text,integer[],integer,integer[],integer[]),
  public.jc_push_device_v3(text,text,integer[],integer,integer[],integer[]) from public,anon,authenticated;
grant execute on function jc_private.push_device_v3(text,text,integer[],integer,integer[],integer[]),
  public.jc_push_device_v3(text,text,integer[],integer,integer[],integer[]) to authenticated;
