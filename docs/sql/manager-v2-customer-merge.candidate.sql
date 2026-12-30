-- Keep the primary contact and its consent settings. Archive duplicate records only after transfer.
create function jc_private.merge_customers_v2(p_primary_id uuid, p_duplicate_ids uuid[], p_resolved_phone text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  ids uuid[];
  wanted text := regexp_replace(coalesce(p_resolved_phone,''),'[[:space:]]','','g');
  candidate text;
  n integer;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_primary_id is null or coalesce(cardinality(p_duplicate_ids),0)=0
     or array_ndims(p_duplicate_ids)<>1 or array_position(p_duplicate_ids,null) is not null
     or p_primary_id=any(p_duplicate_ids)
     or cardinality(p_duplicate_ids)<>(select count(distinct id) from unnest(p_duplicate_ids) as u(id)) then
    raise exception 'Invalid merge selection' using errcode='22023';
  end if;
  ids:=array_prepend(p_primary_id,p_duplicate_ids);
  perform 1 from public.jc_customers where id=any(ids) and archived_at is null order by id for update;
  get diagnostics n=row_count;
  if n<>cardinality(ids) then raise exception 'Customer selection changed' using errcode='40001'; end if;
  select count(distinct nullif(phone,'')),max(phone) into n,candidate
    from public.jc_customers where id=any(ids);
  if n>1 then raise exception 'Different phone numbers' using errcode='JC002'; end if;
  if wanted<>'' and wanted is distinct from candidate then
    raise exception 'Phone changed' using errcode='40001';
  end if;
  -- These ledgers are immutable. Never leave them pointing at a different owner.
  if exists(select 1 from jc_private.payment_events_v2 where customer_id=any(p_duplicate_ids))
    or exists(select 1 from jc_private.local_customer_map_v2 where customer_id=any(p_duplicate_ids)) then
    raise exception 'Protected customer history' using errcode='23503';
  end if;
  update public.jc_orders set customer_id=p_primary_id where customer_id=any(p_duplicate_ids);
  update jc_private.subscriptions_v2 set customer_id=p_primary_id where customer_id=any(p_duplicate_ids);
  if wanted<>'' then
    update public.jc_customers set phone=wanted where id=p_primary_id and phone='';
  end if;
  update public.jc_customers set archived_at=now() where id=any(p_duplicate_ids);
  insert into public.jc_audit(actor,action,entity_id)
    select auth.uid(),'customer.merged',id from unnest(p_duplicate_ids) as u(id);
  insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'customer.consolidated',p_primary_id);
  return p_primary_id;
end $$;

create function public.jc_merge_customers_v2(p_primary_id uuid, p_duplicate_ids uuid[], p_resolved_phone text default null)
returns uuid language sql security invoker set search_path='' as $$
  select jc_private.merge_customers_v2(p_primary_id,p_duplicate_ids,p_resolved_phone)
$$;
revoke all on function jc_private.merge_customers_v2(uuid,uuid[],text),
  public.jc_merge_customers_v2(uuid,uuid[],text) from public, anon, authenticated;
grant execute on function jc_private.merge_customers_v2(uuid,uuid[],text),
  public.jc_merge_customers_v2(uuid,uuid[],text) to authenticated;
