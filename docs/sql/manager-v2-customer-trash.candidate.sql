-- A trashed customer stays hidden from all existing active lists and subscription pickers.
alter table public.jc_customers
  add column trashed_at timestamptz,
  add column trash_from text,
  add constraint jc_customer_trash_state check (
    (trashed_at is null and trash_from is null) or
    (trashed_at is not null and archived_at is not null and trash_from is not null
      and trash_from in ('active','archived'))
  );
create index jc_customers_trashed_at_idx on public.jc_customers(trashed_at) where trashed_at is not null;

create function jc_private.manage_customer_removal_v2(p_id uuid, p_action text, p_confirm text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  c public.jc_customers%rowtype;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_action is null or p_action not in ('trash','restore','purge') then
    raise exception 'Unknown customer action' using errcode='22023';
  end if;
  select * into strict c from public.jc_customers where id=p_id for update;
  if p_action='restore' then
    if c.trashed_at is null then return p_id; end if;
    update public.jc_customers set
      archived_at=case when c.trash_from='archived' then c.archived_at end,
      trashed_at=null, trash_from=null where id=p_id;
  else
    if p_action='trash' and c.trashed_at is not null then return p_id; end if;
    if exists(select 1 from public.jc_orders where customer_id=p_id) then
      raise exception 'Store history prevents removal' using errcode='JC001';
    end if;
    if p_action='trash' then
      if exists(select 1 from jc_private.subscriptions_v2 where customer_id=p_id and state<>'archived') then
        raise exception 'Archive subscriptions first' using errcode='JC001';
      end if;
      update public.jc_customers set
        trash_from=case when c.archived_at is null then 'active' else 'archived' end,
        archived_at=coalesce(c.archived_at,now()), trashed_at=now() where id=p_id;
    else
      if c.trashed_at is null then
        raise exception 'Customer must be in trash' using errcode='JC001';
      end if;
      if p_confirm is distinct from 'SUPPRIMER' then
        raise exception 'Invalid confirmation' using errcode='22023';
      end if;
      if exists(select 1 from jc_private.subscriptions_v2 where customer_id=p_id) then
        raise exception 'Customer has subscriptions' using errcode='23503';
      end if;
      -- Retain ledger and reconciliation references. No cascading customer deletes.
      if exists(select 1 from jc_private.payment_events_v2 where customer_id=p_id)
        or exists(select 1 from jc_private.local_customer_map_v2 where customer_id=p_id) then
        raise exception 'Protected customer history' using errcode='23503';
      end if;
      delete from jc_private.contact_preferences_v2 where customer_id=p_id;
      delete from public.jc_customers where id=p_id;
    end if;
  end if;
  insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'customer.'||p_action,p_id);
  return p_id;
end $$;

create function public.jc_manage_customer_removal_v2(p_id uuid, p_action text, p_confirm text default null)
returns uuid language sql security invoker set search_path='' as $$
  select jc_private.manage_customer_removal_v2(p_id,p_action,p_confirm)
$$;
revoke all on function jc_private.manage_customer_removal_v2(uuid,text,text),
  public.jc_manage_customer_removal_v2(uuid,text,text) from public, anon, authenticated;
grant execute on function jc_private.manage_customer_removal_v2(uuid,text,text),
  public.jc_manage_customer_removal_v2(uuid,text,text) to authenticated;
