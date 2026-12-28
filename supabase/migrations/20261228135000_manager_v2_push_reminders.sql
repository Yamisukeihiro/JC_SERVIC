-- Opt-in device settings. Nothing here enables a scheduler or sends an HTTP request.
create table jc_private.push_config_v2 (
  singleton boolean primary key default true check (singleton),
  public_key text check (public_key ~ '^B[A-Za-z0-9_-]{86}$'),
  vault_id uuid,
  ticket uuid,
  issued_at timestamptz,
  acknowledged_at timestamptz,
  enabled boolean not null default false,
  check ((public_key is null) = (vault_id is null))
);
insert into jc_private.push_config_v2(singleton) values(true);

-- Only a browser endpoint. Empty Web Push messages need no customer record or device keys.
create table jc_private.push_devices_v2 (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (length(endpoint) <= 1800 and
    endpoint ~ '^https://(fcm[.]googleapis[.]com/(fcm/send|wp)/|updates[.]push[.]services[.]mozilla[.]com/wpush/v[12]/|web[.]push[.]apple[.]com/)[A-Za-z0-9_~:.-]{20,}$'),
  offsets_days integer[] not null check (cardinality(offsets_days) <= 4
    and offsets_days <@ array[0,1,3,7] and array_position(offsets_days,null) is null),
  start_days integer[] not null default '{}' check (cardinality(start_days) <= 4
    and start_days <@ array[0,1,3,7] and array_position(start_days,null) is null),
  check (cardinality(start_days)+cardinality(offsets_days)>0),
  hour_utc integer not null check (hour_utc between 0 and 23),
  sent_on date,
  test_requested timestamptz,
  test_delivered timestamptz,
  lease uuid,
  leased_at timestamptz
);
alter table jc_private.push_devices_v2 enable row level security;
alter table jc_private.push_config_v2 enable row level security;
revoke all on jc_private.push_devices_v2,jc_private.push_config_v2 from public,anon,authenticated;

-- A planned start can be a renewal following a period that is still active.
-- Keep it on the day it begins, without treating same-day sales as planned.
create function jc_private.scheduled_starts_v2(p_day date,p_days integer[])
returns table(subscription_id uuid,period_id uuid,starts_on date,activation_state text)
language sql stable security invoker set search_path='' as $$
  select s.id,p.id,p.starts_on,p.activation_state
  from jc_private.subscription_periods_v2 p
  join jc_private.subscriptions_v2 s on s.id=p.subscription_id
  where s.state='open' and p.activation_state in ('pending','activated')
    and p.starts_on>(p.created_at at time zone 'UTC')::date
    and p.starts_on-p_day=any(p_days)
    and not exists (select 1 from jc_private.contact_days_v2 done
      where done.period_id=p.id and done.contact_day=p_day)
$$;
revoke all on function jc_private.scheduled_starts_v2(date,integer[]) from public,anon,authenticated;

-- Only the last non-cancelled period qualifies for expiration alerts.
-- The two categories share the same daily send and the same delivery lease.
create function jc_private.push_due_v2(p_clock timestamptz)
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

-- Net and Cron are installed separately only on the chosen host. The ticket is single-use.
create function jc_private.push_wake_v2()
returns void language plpgsql security definer set search_path='' as $$
declare
  conf jc_private.push_config_v2%rowtype;
  challenge uuid:=gen_random_uuid();
begin
  select * into conf from jc_private.push_config_v2 where singleton for update;
  if not found or not conf.enabled or
      (conf.ticket is not null and conf.issued_at>now()-interval '2 minutes') then return; end if;
  if conf.public_key is not null and not exists (select 1 from jc_private.push_due_v2(now())) then
    return;
  end if;
  update jc_private.push_config_v2 set ticket=challenge,issued_at=now() where singleton;
  perform net.http_post(
    url := 'https://iuhepuyfkplgznrqmxyn.supabase.co/functions/v1/jc-manager-reminders',
    headers := jsonb_build_object('Content-Type','application/json','x-jc-ticket',challenge::text),
    body := '{}'::jsonb, timeout_milliseconds := 30000
  );
end $$;
revoke all on function jc_private.push_wake_v2() from public,anon,authenticated;

-- Server only. Independent invocations cannot claim the same device at the same time.
create function jc_private.push_take_v2(p_clock timestamptz)
returns table(endpoint text,lease uuid,send_day date,is_test boolean)
language sql volatile security invoker set search_path='' as $$
  update jc_private.push_devices_v2 dev set lease=gen_random_uuid(),leased_at=p_clock
  from jc_private.push_due_v2(p_clock) due
  where dev.id=due.device_id and (dev.lease is null or dev.leased_at<p_clock-interval '4 minutes')
    and (due.is_test or dev.sent_on is distinct from (p_clock at time zone 'UTC')::date)
  returning dev.endpoint,dev.lease,case when due.scheduled then (p_clock at time zone 'UTC')::date end,due.is_test
$$;
revoke all on function jc_private.push_take_v2(timestamptz) from public,anon,authenticated;

create function jc_private.push_finish_v2(p_lease uuid,p_day date,p_test boolean,p_status integer)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if p_status in (404,410) then
    delete from jc_private.push_devices_v2 where lease=p_lease;
  elsif p_status between 200 and 299 then
    update jc_private.push_devices_v2 set sent_on=coalesce(p_day,sent_on),
      test_delivered=case when p_test then now() else test_delivered end,
      lease=null,leased_at=null where lease=p_lease;
  else
    update jc_private.push_devices_v2 set lease=null,leased_at=null where lease=p_lease;
  end if;
end $$;
revoke all on function jc_private.push_finish_v2(uuid,date,boolean,integer) from public,anon,authenticated;

create function jc_private.push_device_v2(p_action text,p_endpoint text,p_days integer[],p_hour integer,
  p_start_days integer[] default '{}'::integer[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  conf jc_private.push_config_v2%rowtype;
  dev jc_private.push_devices_v2%rowtype;
  choices integer[];
  starts integer[];
begin
  if actor is null or jc_private.staff_role() is distinct from 'owner'
     or not exists (select 1 from jc_private.manager_access a where a.singleton and
        a.mode='owner_only' and a.owner_id=actor) then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_action is null or p_action not in ('status','save','remove','test','starts') or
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
         p_start_days is null or cardinality(p_days)+cardinality(p_start_days)=0
         or cardinality(p_days)>4 or cardinality(p_start_days)>4
         or array_ndims(p_days)>1 or array_ndims(p_start_days)>1
         or array_position(p_days,null) is not null or array_position(p_start_days,null) is not null
         or not p_days <@ array[0,1,3,7] or not p_start_days <@ array[0,1,3,7] then
        raise exception 'Invalid schedule' using errcode='22023';
      end if;
      choices:=array(select distinct v from unnest(p_days) v order by v desc);
      starts:=array(select distinct v from unnest(p_start_days) v order by v desc);
      perform 1 from jc_private.manager_access where singleton for update;
      if not exists (select 1 from jc_private.push_devices_v2 where owner_id=actor and endpoint=p_endpoint)
       and (select count(*) from jc_private.push_devices_v2 where owner_id=actor)>=10 then
        raise exception 'Device limit reached' using errcode='54000';
      end if;
      insert into jc_private.push_devices_v2(owner_id,endpoint,offsets_days,hour_utc,start_days)
        values(actor,p_endpoint,choices,p_hour,starts)
      on conflict(endpoint) do update set offsets_days=excluded.offsets_days,hour_utc=excluded.hour_utc,
        start_days=excluded.start_days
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
  if p_action='starts' then
    if not conf.enabled or dev.id is null or cardinality(dev.start_days)=0 then return '[]'::jsonb;end if;
    return coalesce((select jsonb_agg(to_jsonb(q) order by q.starts_on,q.period_id)
      from jc_private.scheduled_starts_v2((now() at time zone 'UTC')::date,dev.start_days) q),'[]'::jsonb);
  end if;
  return jsonb_build_object('key',case when conf.enabled then conf.public_key end,
    'active',dev.id is not null,'days',dev.offsets_days,'hour',dev.hour_utc,'start_days',dev.start_days);
end $$;
create function public.jc_push_device_v2(p_action text,p_endpoint text,p_days integer[],p_hour integer,
  p_start_days integer[] default '{}'::integer[])
returns jsonb language sql security invoker set search_path='' as $$
  select jc_private.push_device_v2(p_action,p_endpoint,p_days,p_hour,p_start_days)
$$;
revoke all on function jc_private.push_device_v2(text,text,integer[],integer,integer[]),public.jc_push_device_v2(text,text,integer[],integer,integer[]) from public,anon,authenticated;
grant execute on function jc_private.push_device_v2(text,text,integer[],integer,integer[]),public.jc_push_device_v2(text,text,integer[],integer,integer[]) to authenticated;
