-- Candidate read API, owner only; no financial inference.
create function jc_private.list_subscriptions_v2(p_query text,p_status text,p_offset integer,p_customer uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d date:=(now() at time zone 'UTC')::date; result jsonb;
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_query is null or length(p_query)>120 or p_offset is null or p_offset<0 or p_offset>100000 or p_status is null or p_status not in ('all','draft','planned','pending_activation','active','due_soon','expired','suspended','cancelled','archived') then raise exception 'Invalid filters';end if;
 with base as (
 select s.id,s.source,s.state,s.historical_label,c.id as customer_id,c.name as customer_name,c.phone,
 case when s.state<>'open' then s.state
 when current_p.id is not null then case when current_p.activation_state='pending' then 'pending_activation' when current_p.ends_on<=d+7 then 'due_soon' else 'active' end
 when next_p.id is not null then 'planned'
 when last_p.id is not null then 'expired' else 'pending_activation' end as status,
 coalesce(current_p.id,next_p.id,last_p.id) as period_id,
 coalesce(current_p.starts_on,next_p.starts_on,last_p.starts_on) as starts_on,
 coalesce(current_p.ends_on,next_p.ends_on,last_p.ends_on) as ends_on,
 coalesce(current_p.activation_state,next_p.activation_state,last_p.activation_state) as activation_state,
 latest.id as latest_period_id,latest.ends_on as latest_ends_on,latest.activation_state as latest_activation_state, lp.product_id as product_id,lp.label as formula_label,lp.price_xof as latest_catalogue_price, displayed_plan.label as displayed_formula_label, displayed_plan.price_xof as catalogue_price
 from jc_private.subscriptions_v2 s join public.jc_customers c on c.id=s.customer_id
 left join lateral(select p.* from jc_private.subscription_periods_v2 p where p.subscription_id=s.id and p.activation_state<>'cancelled' and p.starts_on<=d and p.ends_on>d order by p.starts_on desc,p.id limit 1) current_p on true
 left join lateral(select p.* from jc_private.subscription_periods_v2 p where p.subscription_id=s.id and p.activation_state<>'cancelled' and p.starts_on>d order by p.starts_on,p.id limit 1) next_p on true
 left join lateral(select p.* from jc_private.subscription_periods_v2 p where p.subscription_id=s.id and p.activation_state<>'cancelled' and p.ends_on<=d order by p.ends_on desc,p.id limit 1) last_p on true
 left join lateral(select p.* from jc_private.subscription_periods_v2 p where p.subscription_id=s.id order by p.ends_on desc,p.id limit 1) latest on true
 left join jc_private.plans_v2 lp on lp.id=latest.plan_id
 left join jc_private.plans_v2 displayed_plan on displayed_plan.id=coalesce(current_p.plan_id,next_p.plan_id,last_p.plan_id)
 where (p_customer is null or c.id=p_customer) and (strpos(lower(c.name||' '||c.phone||' '||s.historical_label),lower(trim(p_query)))>0 or trim(p_query)='')
 ), filtered as (select * from base where p_status='all' or status=p_status or (p_status='active' and status='due_soon')),
 page as (select * from filtered order by ends_on nulls last,id limit 30 offset p_offset)
 select jsonb_build_object('today',d,'count',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(page) order by ends_on nulls last,id) from page),'[]'::jsonb)) into result;
 return result;
end $$;
revoke all on function jc_private.list_subscriptions_v2(text,text,integer,uuid) from public,anon,authenticated;
grant execute on function jc_private.list_subscriptions_v2(text,text,integer,uuid) to authenticated;
create function public.jc_list_subscriptions_v2(p_query text,p_status text,p_offset integer,p_customer uuid default null)
returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.list_subscriptions_v2(p_query,p_status,p_offset,p_customer)$$;
revoke all on function public.jc_list_subscriptions_v2(text,text,integer,uuid) from public,anon,authenticated;
grant execute on function public.jc_list_subscriptions_v2(text,text,integer,uuid) to authenticated;


-- Owner-only bounded detail: no credentials or payment references exposed.
create function jc_private.subscription_detail_v2(p_subscription uuid,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_subscription is null or p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'Invalid detail';end if;
 select jsonb_build_object(
 'id',s.id,'customer',jsonb_build_object('id',c.id,'name',c.name,'phone',c.phone),
 'label',s.historical_label,'source',s.source,'state',s.state,'note',s.note,'assigned_email',s.assigned_email,
 'count',(select count(*) from jc_private.subscription_periods_v2 p where p.subscription_id=s.id),
 'periods',coalesce((select jsonb_agg(to_jsonb(q) order by q.starts_on desc,q.id) from (
 select p.id,p.starts_on,p.ends_on,p.activation_state,p.activated_at,p.previous_period_id,p.agreed_price_xof,z.label as formula_label,z.price_xof as catalogue_price,z.version as formula_version from jc_private.subscription_periods_v2 p left join jc_private.plans_v2 z on z.id=p.plan_id where p.subscription_id=s.id order by p.starts_on desc,p.id limit 20 offset p_offset) q),'[]'::jsonb),
 'events',coalesce((select jsonb_agg(to_jsonb(e) order by e.occurred_at desc,e.id) from (
 select id,kind,period_id,occurred_at from jc_private.subscription_events_v2 where subscription_id=s.id order by occurred_at desc,id limit 20) e),'[]'::jsonb),
 'customer_subscription_count',(select count(*) from jc_private.subscriptions_v2 x where x.customer_id=c.id))
 into result from jc_private.subscriptions_v2 s join public.jc_customers c on c.id=s.customer_id where s.id=p_subscription;
 if result is null then raise exception 'Subscription not found';end if;
 return result;
end $$;
revoke all on function jc_private.subscription_detail_v2(uuid,integer) from public,anon,authenticated;
grant execute on function jc_private.subscription_detail_v2(uuid,integer) to authenticated;
create function public.jc_subscription_detail_v2(p_subscription uuid,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.subscription_detail_v2(p_subscription,p_offset)$$;
revoke all on function public.jc_subscription_detail_v2(uuid,integer) from public,anon,authenticated;
grant execute on function public.jc_subscription_detail_v2(uuid,integer) to authenticated;


-- Stable service identity and immutable versioned formula snapshots, based on live Store prices.
alter table jc_private.services_v2 add column product_id text unique references public.jc_products(id);
create function jc_private.save_catalogue_period_v2(p_id uuid,p_period uuid,p_customer uuid,p_product text,p_duration text,p_expected_price integer,p_start date,p_end date,p_previous uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); s jc_private.subscriptions_v2%rowtype; p jc_private.subscription_periods_v2%rowtype; prev jc_private.subscription_periods_v2%rowtype;
 product public.jc_products%rowtype; price public.jc_prices%rowtype; service uuid; plan uuid; v integer; fixed_days integer; expected_end date; display_label text;
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_id is null or p_period is null or p_customer is null or p_product is null or p_duration is null or p_expected_price is null or p_start is null or p_end is null then raise exception 'Invalid catalogue period';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,0));
 select * into s from jc_private.subscriptions_v2 where id=p_id for update;
 select * into p from jc_private.subscription_periods_v2 where id=p_period;
 if found then
  if p.subscription_id<>p_id or s.customer_id<>p_customer or p.previous_period_id is distinct from p_previous or p.starts_on<>p_start or p.ends_on<>p_end or not exists(select 1 from jc_private.plans_v2 z where z.id=p.plan_id and z.product_id=p_product and z.label=p_duration and z.price_xof=p_expected_price) then raise exception 'Request already used';end if;
  return case when p_previous is null then p_id else p_period end;
 end if;
 select * into strict product from public.jc_products where id=p_product and active and availability<>'unavailable' for share;
 select * into strict price from public.jc_prices where product_id=p_product and duration=p_duration and active and months is not null for share;
 if price.unit_price<>p_expected_price then raise exception 'Catalogue price changed';end if;
 fixed_days:=case when price.duration='1 an (365 jours)' then 365 else null end;
 expected_end:=case when fixed_days is not null then p_start+fixed_days else (p_start+make_interval(months=>price.months))::date end;
 if p_end<>expected_end then raise exception 'Catalogue duration mismatch';end if;
 display_label:=product.name||' — '||price.duration;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_product,2));
 insert into jc_private.services_v2(name,product_id) values(product.name,p_product) on conflict(product_id) do nothing;
 select id into strict service from jc_private.services_v2 where product_id=p_product and active;
 select id into plan from jc_private.plans_v2 where service_id=service and label=price.duration and product_id=p_product and price_xof=price.unit_price and months is not distinct from (case when fixed_days is null then price.months else null end) and days is not distinct from fixed_days and active order by version desc limit 1;
 if plan is null then
  select coalesce(max(version),0)+1 into v from jc_private.plans_v2 where service_id=service and plans_v2.label=price.duration;
  insert into jc_private.plans_v2(service_id,product_id,label,months,days,price_xof,version) values(service,p_product,price.duration,case when fixed_days is null then price.months else null end,fixed_days,price.unit_price,v) returning id into plan;
 end if;
 if p_previous is null then
  if s.id is not null then raise exception 'Request already used';end if;
  insert into jc_private.subscriptions_v2(id,customer_id,service_id,historical_label,source,state) values(p_id,p_customer,service,display_label,'manual','open');
 else
  if s.id is null or s.source<>'manual' or s.state<>'open' or s.customer_id<>p_customer or s.service_id is distinct from service then raise exception 'Invalid catalogue renewal';end if;
  select * into strict prev from jc_private.subscription_periods_v2 where id=p_previous and subscription_id=p_id;
  if prev.activation_state<>'activated' or p_start<prev.ends_on then raise exception 'Invalid renewal';end if;
 end if;
 -- Reference price is snapshotted in plan; no agreed amount or verified payment inferred.
 insert into jc_private.subscription_periods_v2(id,subscription_id,plan_id,previous_period_id,starts_on,ends_on) values(p_period,p_id,plan,p_previous,p_start,p_end);
 insert into jc_private.subscription_events_v2(subscription_id,period_id,kind,actor_id) values(p_id,p_period,case when p_previous is null then 'created' else 'renewed' end,actor);
 return case when p_previous is null then p_id else p_period end;
end $$;
revoke all on function jc_private.save_catalogue_period_v2(uuid,uuid,uuid,text,text,integer,date,date,uuid) from public,anon,authenticated;
grant execute on function jc_private.save_catalogue_period_v2(uuid,uuid,uuid,text,text,integer,date,date,uuid) to authenticated;
create function public.jc_save_catalogue_period_v2(p_id uuid,p_period uuid,p_customer uuid,p_product text,p_duration text,p_expected_price integer,p_start date,p_end date,p_previous uuid)
returns uuid language sql security invoker set search_path='' as $$select jc_private.save_catalogue_period_v2(p_id,p_period,p_customer,p_product,p_duration,p_expected_price,p_start,p_end,p_previous)$$;
revoke all on function public.jc_save_catalogue_period_v2(uuid,uuid,uuid,text,text,integer,date,date,uuid) from public,anon,authenticated;
grant execute on function public.jc_save_catalogue_period_v2(uuid,uuid,uuid,text,text,integer,date,date,uuid) to authenticated;

-- A catalogue-backed subscription must never silently lose its formula on renewal.
create function jc_private.require_catalogue_plan_v2() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.plan_id is null and exists(select 1 from jc_private.subscriptions_v2 s join jc_private.services_v2 v on v.id=s.service_id where s.id=new.subscription_id and v.product_id is not null) then raise exception 'Catalogue plan required';end if;
 return new;
end $$;
revoke all on function jc_private.require_catalogue_plan_v2() from public,anon,authenticated;
create trigger require_catalogue_plan_v2 before insert on jc_private.subscription_periods_v2 for each row execute function jc_private.require_catalogue_plan_v2();

-- Search using literal substrings, not a URL-encoded PostgREST LIKE pattern.
-- SECURITY INVOKER preserves the existing customer RLS, with an explicit owner gate.
create function public.jc_find_customers_v2(p_query text)
returns table(id uuid,name text,phone text) language plpgsql stable security invoker set search_path='' as $search$
begin
 if auth.uid() is null or public.jc_my_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_query is null or length(p_query)>100 then raise exception 'Invalid customer search';end if;
 return query select c.id,c.name,c.phone from public.jc_customers c
 where trim(p_query)='' or strpos(lower(c.name),lower(trim(p_query)))>0 or strpos(c.phone,trim(p_query))>0
 order by c.name,c.id limit 50;
end $search$;
revoke all on function public.jc_find_customers_v2(text) from public,anon,authenticated;
grant execute on function public.jc_find_customers_v2(text) to authenticated;
