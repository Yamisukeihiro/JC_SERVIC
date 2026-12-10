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
 latest.id as latest_period_id,latest.ends_on as latest_ends_on,latest.activation_state as latest_activation_state
 from jc_private.subscriptions_v2 s join public.jc_customers c on c.id=s.customer_id
 left join lateral(select p.* from jc_private.subscription_periods_v2 p where p.subscription_id=s.id and p.activation_state<>'cancelled' and p.starts_on<=d and p.ends_on>d order by p.starts_on desc,p.id limit 1) current_p on true
 left join lateral(select p.* from jc_private.subscription_periods_v2 p where p.subscription_id=s.id and p.activation_state<>'cancelled' and p.starts_on>d order by p.starts_on,p.id limit 1) next_p on true
 left join lateral(select p.* from jc_private.subscription_periods_v2 p where p.subscription_id=s.id and p.activation_state<>'cancelled' and p.ends_on<=d order by p.ends_on desc,p.id limit 1) last_p on true
 left join lateral(select p.* from jc_private.subscription_periods_v2 p where p.subscription_id=s.id order by p.ends_on desc,p.id limit 1) latest on true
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
 select p.id,p.starts_on,p.ends_on,p.activation_state,p.activated_at,p.previous_period_id,p.agreed_price_xof from jc_private.subscription_periods_v2 p where p.subscription_id=s.id order by p.starts_on desc,p.id limit 20 offset p_offset) q),'[]'::jsonb),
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
