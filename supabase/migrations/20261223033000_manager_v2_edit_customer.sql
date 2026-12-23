-- Owner-only customer contact update RPC (name & international phone) with audit logging.
create or replace function jc_private.update_customer_v2(p_id uuid, p_name text, p_phone text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  c public.jc_customers%rowtype;
  normalized_name text := trim(coalesce(p_name, ''));
  normalized_phone text := trim(coalesce(p_phone, ''));
begin
  if actor is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode = '42501';
  end if;
  if p_id is null
    or length(normalized_name) not between 1 and 100
    or normalized_name ~ '[[:cntrl:]]'
    or (normalized_phone <> '' and normalized_phone !~ '^[+][1-9][0-9]{7,14}$')
  then
    raise exception 'Invalid contact';
  end if;

  select * into strict c from public.jc_customers where id = p_id for update;
  if c.name = normalized_name and c.phone = normalized_phone then
    return p_id;
  end if;

  update public.jc_customers
  set name = normalized_name,
      phone = normalized_phone
  where id = p_id;

  insert into public.jc_audit(actor, action, entity_id)
  values (actor, 'customer.updated', p_id);

  return p_id;
end $$;

revoke all on function jc_private.update_customer_v2(uuid, text, text) from public, anon, authenticated;
grant execute on function jc_private.update_customer_v2(uuid, text, text) to authenticated;

create or replace function public.jc_update_customer_v2(p_id uuid, p_name text, p_phone text)
returns uuid language sql security invoker set search_path='' as $$
  select jc_private.update_customer_v2(p_id, p_name, p_phone)
$$;

revoke all on function public.jc_update_customer_v2(uuid, text, text) from public, anon, authenticated;
grant execute on function public.jc_update_customer_v2(uuid, text, text) to authenticated;
