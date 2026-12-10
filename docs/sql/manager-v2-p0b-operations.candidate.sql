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
