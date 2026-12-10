-- Candidate P0-D. Read-only preview and explicit import of one synchronized record.
-- Never run on production before reconciliation. Local JSON remains a separate source.
create function jc_private.migration_source_v2(p_source text,p_legacy uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare payload jsonb;
begin
 if p_source='manual_register' then
  select to_jsonb(r) into payload from jc_private.subscription_register r where r.id=p_legacy;
 elsif p_source='store_subscription' then
  select jsonb_build_object('id',s.id,'order_item_id',s.order_item_id,'unit_number',s.unit_number,'starts_on',s.starts_on,'expires_on',s.expires_on,'created_at',s.created_at,'customer_id',o.customer_id,'service',i.product_name,'unit_price',i.unit_price)
  into payload from public.jc_subscriptions s join public.jc_order_items i on i.id=s.order_item_id join public.jc_orders o on o.id=i.order_id where s.id=p_legacy;
 else raise exception 'Invalid migration source';
 end if;
 if payload is null then raise exception 'Source not found';end if;
 return payload;
end $$;
revoke all on function jc_private.migration_source_v2(text,uuid) from public,anon,authenticated;

create function jc_private.preview_import_v2(p_source text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_source is null or p_source not in ('manual_register','store_subscription') or p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'Invalid preview';end if;
 with ids as (
 select id from jc_private.subscription_register where p_source='manual_register'
 union all select id from public.jc_subscriptions where p_source='store_subscription'
 ), page as (select id from ids order by id limit 30 offset p_offset),
 payloads as (select id,jc_private.migration_source_v2(p_source,id) as data from page),
 rows as (
 select x.id,encode(sha256(convert_to(x.data::text,'UTF8')),'hex') as source_hash,
 x.data->>'service' as service,x.data->>'starts_on' as starts_on,x.data->>'expires_on' as expires_on,
 x.data->>'customer_id' as customer_id,x.data->>'last_name' as last_name,x.data->>'first_name' as first_name,x.data->>'phone' as phone,
 coalesce((x.data->>'archived')::boolean,false) as archived,l.subscription_id as imported_subscription_id,
 case when l.legacy_id is not null then case when l.source_hash=encode(sha256(convert_to(x.data::text,'UTF8')),'hex') then 'imported' else 'source_changed' end
 when x.data->>'expires_on' is null then 'missing_dates'
 when p_source='manual_register' then 'match_customer'
 else 'ready' end as status
 from payloads x left join jc_private.subscription_import_ledger_v2 l on l.source=p_source and l.legacy_id=x.id
 )
 select jsonb_build_object('count',(select count(*) from ids),'rows',coalesce((select jsonb_agg(to_jsonb(rows) order by id) from rows),'[]'::jsonb)) into result;
 return result;
end $$;

create function jc_private.import_subscription_v2(p_source text,p_legacy uuid,p_hash text,p_customer uuid,p_confirm_activation boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); x jsonb; hash text; existing jc_private.subscription_import_ledger_v2%rowtype; s uuid; p uuid; c uuid; label text; start_date date; end_date date; archived boolean; activated boolean;
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_source is null or p_source not in ('manual_register','store_subscription') or p_legacy is null or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' or p_confirm_activation is null then raise exception 'Invalid import';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_source||':'||p_legacy::text,0));
 if p_source='manual_register' then perform 1 from jc_private.subscription_register where id=p_legacy for share;
 else perform 1 from public.jc_subscriptions where id=p_legacy for share;end if;
 x:=jc_private.migration_source_v2(p_source,p_legacy);
 hash:=encode(sha256(convert_to(x::text,'UTF8')),'hex');
 if hash<>p_hash then raise exception 'Source changed' using errcode='40001';end if;
 c:=case when p_source='store_subscription' then (x->>'customer_id')::uuid else p_customer end;
 if c is null or (p_source='store_subscription' and p_customer is not null and p_customer<>c) then raise exception 'Customer must be verified';end if;
 -- Serialize imports for the same verified client across the two sources.
 perform 1 from public.jc_customers where id=c for update;
 if not found then raise exception 'Customer not found';end if;
 activated:=p_source='store_subscription' or p_confirm_activation;
 select * into existing from jc_private.subscription_import_ledger_v2 where source=p_source and legacy_id=p_legacy;
 if found then
  if existing.source_hash<>hash or not exists(select 1 from jc_private.subscriptions_v2 sub where sub.id=existing.subscription_id and sub.customer_id=c) then raise exception 'Import conflict';end if;
  return existing.subscription_id;
 end if;
 label:=trim(x->>'service');start_date:=(x->>'starts_on')::date;end_date:=(x->>'expires_on')::date;
 archived:=coalesce((x->>'archived')::boolean,false);
 if start_date is null or end_date is null or end_date<=start_date or label is null or length(label) not between 1 and 120 then raise exception 'Invalid historical period';end if;
 -- No automatic deduplication by name or phone. Owner chooses the customer for manual records.
 -- Detect identical candidate periods and stop rather than create a likely duplicate.
 if exists(select 1 from jc_private.subscriptions_v2 sub join jc_private.subscription_periods_v2 per on per.subscription_id=sub.id where sub.customer_id=c and lower(sub.historical_label)=lower(label) and per.starts_on=start_date and per.ends_on=end_date
 and (p_source='manual_register' or sub.source<>'store' or per.order_item_id=(x->>'order_item_id')::uuid and per.unit_number=(x->>'unit_number')::integer)) then raise exception 'Possible duplicate; reconcile manually';end if;
 insert into jc_private.subscriptions_v2(customer_id,historical_label,source,state,assigned_email,note)
 values(c,label,case when p_source='store_subscription' then 'store' else 'migration' end,case when archived then 'archived' else 'open' end,coalesce(x->>'assigned_email',''),coalesce(x->>'note','')) returning id into s;
 insert into jc_private.subscription_periods_v2(subscription_id,order_item_id,unit_number,starts_on,ends_on,activation_state,activated_at,activated_by,agreed_price_xof)
 values(s,(x->>'order_item_id')::uuid,(x->>'unit_number')::integer,start_date,end_date,case when activated then 'activated' else 'pending' end,
 case when activated then now() end,case when activated then actor end,(x->>'unit_price')::integer) returning id into p;
 insert into jc_private.subscription_events_v2(subscription_id,period_id,kind,actor_id) values(s,p,'imported',actor);
 insert into jc_private.subscription_import_ledger_v2(source,legacy_id,period_id,subscription_id,source_hash) values(p_source,p_legacy,p,s,hash);
 return s;
end $$;
revoke all on function jc_private.preview_import_v2(text,integer),jc_private.import_subscription_v2(text,uuid,text,uuid,boolean) from public,anon,authenticated;
grant execute on function jc_private.preview_import_v2(text,integer),jc_private.import_subscription_v2(text,uuid,text,uuid,boolean) to authenticated;
create function public.jc_preview_import_v2(p_source text,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.preview_import_v2(p_source,p_offset)$$;
create function public.jc_import_subscription_v2(p_source text,p_legacy uuid,p_hash text,p_customer uuid,p_confirm_activation boolean)
returns uuid language sql security invoker set search_path='' as $$select jc_private.import_subscription_v2(p_source,p_legacy,p_hash,p_customer,p_confirm_activation)$$;
revoke all on function public.jc_preview_import_v2(text,integer),public.jc_import_subscription_v2(text,uuid,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.jc_preview_import_v2(text,integer),public.jc_import_subscription_v2(text,uuid,text,uuid,boolean) to authenticated;
