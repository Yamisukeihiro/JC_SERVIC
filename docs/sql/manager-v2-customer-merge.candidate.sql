-- Candidate SQL migration: direct merge of duplicate customer records
-- Target: public.jc_customers, public.jc_v2_subscriptions, public.jc_orders
-- Owner-only RPC: public.jc_merge_customers_v2

create or replace function public.jc_merge_customers_v2(
  p_primary_id uuid,
  p_duplicate_ids uuid[],
  p_resolved_phone text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_primary public.jc_customers%rowtype;
  v_dup_ids uuid[];
  v_dup_id uuid;
  v_phone text;
begin
  if coalesce(public.jc_my_role(), '') <> 'owner' then
    raise exception 'Owner role required' using errcode = '42501';
  end if;

  if p_primary_id is null or p_duplicate_ids is null or cardinality(p_duplicate_ids) = 0 then
    raise exception 'Invalid merge arguments' using errcode = '22023';
  end if;

  select array_agg(distinct d)
    into v_dup_ids
    from unnest(p_duplicate_ids) as d
   where d is not null and d <> p_primary_id;

  if v_dup_ids is null or cardinality(v_dup_ids) = 0 then
    raise exception 'No duplicate customer ids provided' using errcode = '22023';
  end if;

  select *
    into v_primary
    from public.jc_customers
   where id = p_primary_id
   for update;

  if not found then
    raise exception 'Primary customer not found' using errcode = 'P0002';
  end if;

  -- Lock duplicates to prevent concurrent edits during reassignment.
  perform 1
     from public.jc_customers
    where id = any(v_dup_ids)
    for update;

  -- Reassign all V2 subscriptions to the primary customer.
  update public.jc_v2_subscriptions
     set customer_id = p_primary_id
   where customer_id = any(v_dup_ids);

  -- Reassign store / direct orders when jc_orders references customer_id.
  if to_regclass('public.jc_orders') is not null then
    execute 'update public.jc_orders set customer_id = $1 where customer_id = any($2)'
      using p_primary_id, v_dup_ids;
  end if;

  -- Fill missing phone on primary customer if a resolved phone was supplied.
  v_phone := nullif(btrim(coalesce(p_resolved_phone, '')), '');
  if v_phone is not null and nullif(btrim(coalesce(v_primary.phone, '')), '') is null then
    update public.jc_customers
       set phone = v_phone
     where id = p_primary_id;
  end if;

  -- Delete merged duplicates cleanly (fallback to archiving if legacy references remain).
  foreach v_dup_id in array v_dup_ids loop
    begin
      delete from public.jc_customers where id = v_dup_id;
    exception
      when foreign_key_violation then
        update public.jc_customers
           set active = false,
               archived_at = coalesce(archived_at, now())
         where id = v_dup_id;
    end;
  end loop;

  return p_primary_id;
end;
$$;

revoke all on function public.jc_merge_customers_v2(uuid, uuid[], text) from public;
grant execute on function public.jc_merge_customers_v2(uuid, uuid[], text) to authenticated;
