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
-- Directory metadata is private. Keep one capacity and one validity history per existing seat key.
create table jc_private.email_accounts_v2 (
  id uuid primary key default gen_random_uuid(),
  account_key text not null unique,
  email text not null check(length(email)<=254),
  service_family text not null check(length(service_family) between 1 and 120),
  monthly_cost_xof integer check(monthly_cost_xof between 0 and 50000000),
  status text not null check(status in ('active','reserve','replace','retired')),
  notes text not null default '' check(length(notes)<=1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index email_accounts_v2_pair on jc_private.email_accounts_v2(email,lower(service_family));
alter table jc_private.email_accounts_v2 enable row level security;
revoke all on jc_private.email_accounts_v2 from public,anon,authenticated;

-- One seat per subscription, including reserved starts. A renewal is not an extra seat.
create view jc_private.directory_seats_v2 with (security_invoker=true) as
  select s.id,lower(trim(s.assigned_email)) as email,
    jc_private.seat_key_v2(s.assigned_email,v.product_id,s.historical_label) as account_key,
    lower(trim(regexp_replace(s.historical_label,'[[:space:]]+[—–-][[:space:]]+.*$',''))) as family
  from jc_private.subscriptions_v2 s left join jc_private.services_v2 v on v.id=s.service_id
  where s.state='open' and trim(s.assigned_email)<>''
    and exists (select 1 from jc_private.subscription_periods_v2 p where p.subscription_id=s.id
      and p.activation_state<>'cancelled' and p.ends_on>(now() at time zone 'UTC')::date);
revoke all on jc_private.directory_seats_v2 from public,anon,authenticated;

create function jc_private.directory_key_v2(address text, family_name text)
returns text language plpgsql stable security invoker set search_path='' as $$
declare
  k text;
  n integer;
  family_label text:=lower(trim(family_name));
  product text;
begin
  if address is null or address !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    or length(address)>254 or strpos(address,'::')>0 or family_label is null
    or length(family_label) not between 1 and 120 or family_label ~ '[[:cntrl:]]' then
    raise exception 'Invalid account or service' using errcode='22023';
  end if;
  select count(distinct account_key),min(account_key) into n,k from jc_private.directory_seats_v2
    where email=address and family=family_label;
  if n>1 then raise exception 'Ambiguous account' using errcode='40001'; end if;
  if k is not null then return k; end if;
  -- Reuse the original identity after a transfer, even if the catalogue has since changed.
  select account_key into k from jc_private.email_accounts_v2
    where email=address and lower(service_family)=family_label;
  if k is not null then return k; end if;
  select id into product from public.jc_products where lower(name)=family_label or lower(id)=family_label
    order by (lower(name)=family_label) desc,id limit 1;
  return jc_private.seat_key_v2(address,product,family_name);
end $$;
revoke all on function jc_private.directory_key_v2(text,text) from public,anon,authenticated;

create function jc_private.directory_capacity_v2(family text) returns integer
language sql immutable security invoker set search_path='' as $$
  select case
    when family ~* '\m(spotify|youtube|prime|apple|icloud|duolingo)\M' then 6
    when family ~* '\m(disney|crunchyroll)\M' then 4
    when family ~* '\mcanal\M' then 2 when family ~* '\miptv\M' then 1 else 5 end
$$;
revoke all on function jc_private.directory_capacity_v2(text) from public,anon,authenticated;

create function jc_private.list_email_accounts_v2()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  return (select coalesce(jsonb_agg(
      to_jsonb(a) || jsonb_build_object('capacity',coalesce(c.capacity,jc_private.directory_capacity_v2(a.service_family)),
        'supplier_expires_on',v.expires_on,'interrupted',coalesce(v.coverage_gaps @> (now() at time zone 'UTC')::date,false))
      order by a.email,a.service_family),'[]'::jsonb)
    from jc_private.email_accounts_v2 a
    left join jc_private.account_capacities_v2 c using(account_key)
    left join jc_private.account_validity_v2 v using(account_key));
end $$;

create function public.jc_list_email_accounts_v2()
returns jsonb language sql stable security invoker set search_path='' as $$
  select jc_private.list_email_accounts_v2()
$$;
revoke all on function jc_private.list_email_accounts_v2(),
  public.jc_list_email_accounts_v2() from public, anon, authenticated;
grant execute on function jc_private.list_email_accounts_v2(),
  public.jc_list_email_accounts_v2() to authenticated;

create function jc_private.upsert_email_account_v2(p_id uuid, p_email text, p_service_family text, p_capacity integer, p_supplier_expires_on date, p_monthly_cost_xof integer, p_status text, p_notes text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  address text:=lower(trim(p_email));
  family text:=trim(p_service_family);
  k text;
  original text;
  saved uuid;
  used integer;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_capacity is null or p_capacity not between 1 and 50 or p_status is null
     or p_status not in ('active','reserve','replace','retired')
     or p_supplier_expires_on not between date '2000-01-01' and date '2102-12-31'
     or p_monthly_cost_xof not between 0 and 50000000 or length(trim(p_notes))>1000 then
    raise exception 'Invalid account details' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('jc-email-directory',65));
  k:=jc_private.directory_key_v2(address,family);
  perform pg_advisory_xact_lock(hashtextextended(k,60));
  if p_id is not null then
    select account_key into strict original from jc_private.email_accounts_v2 where id=p_id for update;
    if original<>k and exists(select 1 from jc_private.directory_seats_v2 where account_key=original) then
      raise exception 'Account still in use' using errcode='JC001';
    end if;
  end if;
  select count(*) into used from jc_private.directory_seats_v2 where account_key=k;
  if used>0 and p_status='retired' then raise exception 'Account still in use' using errcode='JC001'; end if;
  if p_id is null then
    insert into jc_private.email_accounts_v2(account_key,email,service_family,monthly_cost_xof,status,notes)
      values(k,address,family,p_monthly_cost_xof,p_status,trim(coalesce(p_notes,''))) returning id into saved;
  else
    update jc_private.email_accounts_v2 set account_key=k,email=address,service_family=family,
      monthly_cost_xof=p_monthly_cost_xof,status=p_status,notes=trim(coalesce(p_notes,'')),updated_at=now()
      where id=p_id returning id into strict saved;
  end if;
  insert into jc_private.account_capacities_v2(account_key,capacity) values(k,p_capacity)
    on conflict(account_key) do update set capacity=excluded.capacity;
  if p_supplier_expires_on is null then
    delete from jc_private.account_validity_v2 where account_key=k;
  else
    insert into jc_private.account_validity_v2(account_key,expires_on) values(k,p_supplier_expires_on)
    on conflict(account_key) do update set expires_on=excluded.expires_on,
      renewed_from=case when account_validity_v2.renewed_from<excluded.expires_on then account_validity_v2.renewed_from end,
      coverage_gaps=account_validity_v2.coverage_gaps * datemultirange(daterange(null,excluded.expires_on,'[)'))
      where account_validity_v2.expires_on<>excluded.expires_on;
  end if;
  return saved;
end $$;

create function public.jc_upsert_email_account_v2(p_id uuid, p_email text, p_service_family text, p_capacity integer, p_supplier_expires_on date, p_monthly_cost_xof integer, p_status text, p_notes text)
returns uuid language sql security invoker set search_path='' as $$
  select jc_private.upsert_email_account_v2(p_id,p_email,p_service_family,p_capacity,p_supplier_expires_on,p_monthly_cost_xof,p_status,p_notes)
$$;
revoke all on function jc_private.upsert_email_account_v2(uuid,text,text,integer,date,integer,text,text),
  public.jc_upsert_email_account_v2(uuid,text,text,integer,date,integer,text,text) from public, anon, authenticated;
grant execute on function jc_private.upsert_email_account_v2(uuid,text,text,integer,date,integer,text,text),
  public.jc_upsert_email_account_v2(uuid,text,text,integer,date,integer,text,text) to authenticated;

create function jc_private.delete_email_account_v2(p_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  k text;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('jc-email-directory',65));
  select account_key into strict k from jc_private.email_accounts_v2 where id=p_id for update;
  perform pg_advisory_xact_lock(hashtextextended(k,60));
  if exists(select 1 from jc_private.directory_seats_v2 where account_key=k) then
    raise exception 'Account still in use' using errcode='JC001';
  end if;
  -- Only remove the directory record. Keep any historical supplier coverage and subscription data.
  delete from jc_private.email_accounts_v2 where id=p_id;
  insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'account.removed',p_id);
  return p_id;
end $$;

create function public.jc_delete_email_account_v2(p_id uuid)
returns uuid language sql security invoker set search_path='' as $$
  select jc_private.delete_email_account_v2(p_id)
$$;
revoke all on function jc_private.delete_email_account_v2(uuid),
  public.jc_delete_email_account_v2(uuid) from public, anon, authenticated;
grant execute on function jc_private.delete_email_account_v2(uuid),
  public.jc_delete_email_account_v2(uuid) to authenticated;

create function jc_private.migrate_email_account_v2(p_source_email text, p_target_email text, p_service_family text, p_subscription_ids uuid[], p_old_status text default 'retired')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  src text:=lower(trim(p_source_email));
  dst text:=lower(trim(p_target_email));
  family text:=trim(p_service_family);
  old_key text;
  new_key text;
  expected uuid[];
  actual uuid[];
  slots integer;
  used integer;
  moved integer;
  today date:=(now() at time zone 'UTC')::date;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if src is null or dst is null or src=dst or p_old_status is null or p_old_status not in ('replace','retired')
    or coalesce(cardinality(p_subscription_ids),0)=0 or array_ndims(p_subscription_ids)<>1
    or array_position(p_subscription_ids,null) is not null then
    raise exception 'Invalid account migration' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('jc-email-directory',65));
  -- Lock both sets in a fixed order. Renewals and cancellations also lock their parent.
  perform 1 from jc_private.subscriptions_v2 s
    where lower(trim(s.assigned_email)) in (src,dst) or s.id=any(p_subscription_ids)
    order by s.id for update;
  old_key:=jc_private.directory_key_v2(src,family);
  new_key:=jc_private.directory_key_v2(dst,family);
  if substr(old_key,length(src)+1)<>substr(new_key,length(dst)+1) then
    -- A manual label can also be a catalogue product name. A brand-new destination
    -- inherits the source identity. Never substitute a key already used by another service.
    if exists(select 1 from jc_private.email_accounts_v2 where account_key=new_key)
      or exists(select 1 from jc_private.directory_seats_v2 where account_key=new_key)
      or exists(select 1 from jc_private.account_capacities_v2 where account_key=new_key)
      or exists(select 1 from jc_private.account_validity_v2 where account_key=new_key) then
      raise exception 'Different services' using errcode='JC003';
    end if;
    new_key:=dst||substr(old_key,length(src)+1);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(old_key,60));
  perform pg_advisory_xact_lock(hashtextextended(new_key,60));
  select array_agg(id order by id) into expected from unnest(p_subscription_ids) as u(id);
  select array_agg(id order by id) into actual from jc_private.directory_seats_v2
    where account_key=old_key and email=src;
  if actual is distinct from expected then
    raise exception 'Subscription selection changed' using errcode='40001';
  end if;
  if exists(select 1 from jc_private.email_accounts_v2
      where account_key=new_key and status not in ('active','reserve'))
    or exists(select 1 from jc_private.account_validity_v2
      where account_key=new_key and (expires_on<=today or coverage_gaps @> today)) then
    raise exception 'Target unavailable' using errcode='JC004';
  end if;
  select capacity into slots from jc_private.account_capacities_v2 where account_key=new_key;
  slots:=coalesce(slots,jc_private.directory_capacity_v2(family));
  select count(*) into used from jc_private.directory_seats_v2 where account_key=new_key;
  if used+cardinality(expected)>slots then
    raise exception 'Insufficient seats' using errcode='JC005';
  end if;
  update jc_private.subscriptions_v2 set assigned_email=dst
    where id=any(actual) and state='open' and lower(trim(assigned_email))=src;
  get diagnostics moved=row_count;
  if moved<>cardinality(expected) then raise exception 'Subscription selection changed' using errcode='40001'; end if;
  insert into jc_private.email_accounts_v2(account_key,email,service_family,status)
    values(old_key,src,family,p_old_status),(new_key,dst,family,'active')
    on conflict(account_key) do update set status=excluded.status,updated_at=now();
  insert into public.jc_audit(actor,action,entity_id)
    select auth.uid(),'account.migrated',id from unnest(actual) as u(id);
  return jsonb_build_object('migrated_count',moved,'source_email',src,'target_email',dst);
end $$;

create function public.jc_migrate_email_account_v2(p_source_email text, p_target_email text, p_service_family text, p_subscription_ids uuid[], p_old_status text default 'retired')
returns jsonb language sql security invoker set search_path='' as $$
  select jc_private.migrate_email_account_v2(p_source_email,p_target_email,p_service_family,p_subscription_ids,p_old_status)
$$;
revoke all on function jc_private.migrate_email_account_v2(text,text,text,uuid[],text),
  public.jc_migrate_email_account_v2(text,text,text,uuid[],text) from public, anon, authenticated;
grant execute on function jc_private.migrate_email_account_v2(text,text,text,uuid[],text),
  public.jc_migrate_email_account_v2(text,text,text,uuid[],text) to authenticated;
-- Serialize with promotion edits and order quotes. Preserve completed orders and their prices.
create function jc_private.delete_promotion_v33(p_id uuid, p_expected_version integer, p_confirm text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  promo jc_private.promotions_v33%rowtype;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_confirm is distinct from 'SUPPRIMER' then
    raise exception 'Invalid confirmation' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('jc-direct-request',0));
  select * into strict promo from jc_private.promotions_v33 where id=p_id for update;
  if promo.version is distinct from p_expected_version then
    raise exception 'Promotion changed' using errcode='40001';
  end if;
  if promo.enabled and promo.ends_at>now() then
    raise exception 'Disable promotion first' using errcode='JC001';
  end if;
  delete from jc_private.promotion_targets_v33 where promotion_id=p_id;
  delete from jc_private.promotion_revisions_v33 where promotion_id=p_id;
  delete from jc_private.promotions_v33 where id=p_id;
  insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'promotion.deleted',p_id);
  return p_id;
end $$;

create function public.jc_delete_promotion_v33(p_id uuid, p_expected_version integer, p_confirm text)
returns uuid language sql security invoker set search_path='' as $$
  select jc_private.delete_promotion_v33(p_id,p_expected_version,p_confirm)
$$;
revoke all on function jc_private.delete_promotion_v33(uuid,integer,text),
  public.jc_delete_promotion_v33(uuid,integer,text) from public, anon, authenticated;
grant execute on function jc_private.delete_promotion_v33(uuid,integer,text),
  public.jc_delete_promotion_v33(uuid,integer,text) to authenticated;
