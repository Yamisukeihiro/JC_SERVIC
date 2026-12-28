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
  offsets_days integer[] not null check (cardinality(offsets_days) between 1 and 4
    and offsets_days <@ array[0,1,3,7] and array_position(offsets_days,null) is null),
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

-- Only consider the last non-cancelled period. A renewal, even pending, supersedes it.
create function jc_private.push_due_v2(p_clock timestamptz)
returns table(device_id uuid,scheduled boolean,is_test boolean)
language sql stable security invoker set search_path='' as $$
  with clock as (select (p_clock at time zone 'UTC')::date as d,
                   extract(hour from p_clock at time zone 'UTC')::integer as h),
  candidates as (
    select dev.id,dev.hour_utc=c.h and dev.sent_on is distinct from c.d and exists (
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
    ) as scheduled,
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

create function jc_private.push_device_v2(p_action text,p_endpoint text,p_days integer[],p_hour integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  conf jc_private.push_config_v2%rowtype;
  dev jc_private.push_devices_v2%rowtype;
  choices integer[];
begin
  if actor is null or jc_private.staff_role() is distinct from 'owner'
     or not exists (select 1 from jc_private.manager_access a where a.singleton and
        a.mode='owner_only' and a.owner_id=actor) then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_action is null or p_action not in ('status','save','remove','test') or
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
         cardinality(p_days) not between 1 and 4 or array_ndims(p_days)<>1
         or array_position(p_days,null) is not null or not p_days <@ array[0,1,3,7] then
        raise exception 'Invalid schedule' using errcode='22023';
      end if;
      select array_agg(distinct v order by v desc) into choices from unnest(p_days) v;
      perform 1 from jc_private.manager_access where singleton for update;
      if not exists (select 1 from jc_private.push_devices_v2 where owner_id=actor and endpoint=p_endpoint)
       and (select count(*) from jc_private.push_devices_v2 where owner_id=actor)>=10 then
        raise exception 'Device limit reached' using errcode='54000';
      end if;
      insert into jc_private.push_devices_v2(owner_id,endpoint,offsets_days,hour_utc)
        values(actor,p_endpoint,choices,p_hour)
      on conflict(endpoint) do update set offsets_days=excluded.offsets_days,hour_utc=excluded.hour_utc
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
  return jsonb_build_object('key',case when conf.enabled then conf.public_key end,
    'active',dev.id is not null,'days',dev.offsets_days,'hour',dev.hour_utc);
end $$;
create function public.jc_push_device_v2(p_action text,p_endpoint text,p_days integer[],p_hour integer)
returns jsonb language sql security invoker set search_path='' as $$
  select jc_private.push_device_v2(p_action,p_endpoint,p_days,p_hour)
$$;
revoke all on function jc_private.push_device_v2(text,text,integer[],integer),public.jc_push_device_v2(text,text,integer[],integer) from public,anon,authenticated;
grant execute on function jc_private.push_device_v2(text,text,integer[],integer),public.jc_push_device_v2(text,text,integer[],integer) to authenticated;
