-- Candidate migration: Custom 3-month & 6-month discount percentages (individual & global batch)
-- Preserves canonical formula labels in public.jc_prices so Store, Promotions, and Orders stay synchronized.

create or replace function jc_private.save_historical_offer_v4(
  p_request uuid,
  p_id text,
  p_expected jsonb,
  p_base integer,
  p_description text,
  p_mime text,
  p_logo text,
  p_confirmed boolean,
  p_discount_3m integer default 5,
  p_discount_6m integer default 10
)
returns jsonb language plpgsql security definer set search_path='' as $save$
declare
  actor uuid := auth.uid();
  old_state jsonb;
  next_state jsonb;
  old_revision jc_private.historical_offer_revisions_v3%rowtype;
  img bytea;
  base_duration text;
  price_3m integer;
  price_6m integer;
begin
  if actor is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode = '42501';
  end if;
  if p_confirmed is distinct from true
    or p_request is null
    or p_expected is null
    or p_id is null
    or p_base is null
    or p_base not between 1 and 100000000
    or p_discount_3m is null
    or p_discount_3m not between 0 and 90
    or p_discount_6m is null
    or p_discount_6m not between 0 and 90
    or p_description is null
    or length(trim(p_description)) not between 10 and 1000
    or (p_logo is null) <> (p_mime is null)
    or (p_logo is not null and (p_mime not in ('image/png','image/jpeg') or length(p_logo) not between 12 and 65536 or p_logo !~ '^[A-Za-z0-9+/]+={0,2}$'))
  then
    raise exception 'Invalid confirmed update';
  end if;

  if p_logo is not null then
    img := decode(p_logo, 'base64');
    if octet_length(img) not between 8 and 49152
      or (p_mime = 'image/png' and substring(img from 1 for 8) <> decode('89504e470d0a1a0a', 'hex'))
      or (p_mime = 'image/jpeg' and substring(img from 1 for 3) <> decode('ffd8ff', 'hex'))
    then
      raise exception 'Invalid raster logo';
    end if;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('jc-direct-request', 0));

  select * into old_revision from jc_private.historical_offer_revisions_v3 where id = p_request;
  if found then
    if old_revision.actor <> actor or old_revision.product_id <> p_id or old_revision.before_state <> p_expected then
      raise exception 'Request already used';
    end if;
    return old_revision.after_state;
  end if;

  perform 1 from public.jc_products where id = p_id for update;
  if not found then raise exception 'Unknown historical offer'; end if;
  perform 1 from public.jc_prices where product_id = p_id order by duration for update;

  old_state := jc_private.historical_offer_state_v3(p_id);
  if old_state is null then raise exception 'Unknown historical offer'; end if;
  if old_state is distinct from p_expected then
    raise exception 'Catalogue conflict' using errcode = '40001';
  end if;

  base_duration := old_state->>'baseDuration';
  price_3m := round(p_base::numeric * 3 * (100 - p_discount_3m) / 100)::int;
  price_6m := round(p_base::numeric * 6 * (100 - p_discount_6m) / 100)::int;
  if price_3m < 1 or price_6m < 1 then
    raise exception 'Invalid discounted price';
  end if;

  if (
    (old_state->>'basePrice')::int <> p_base
    or exists(
      select 1 from public.jc_prices q
      where q.product_id = p_id
        and ((q.duration = '3 mois (-5%)' and q.unit_price <> price_3m)
          or (q.duration = '6 mois (-10%)' and q.unit_price <> price_6m))
    )
  ) and exists(
    select 1 from jc_private.direct_requests r
    where r.order_id is null
      and (r.expires_at + interval '7 days' > now() or exists(select 1 from jc_private.direct_proofs pr where pr.request_id = r.id))
      and exists(select 1 from jsonb_array_elements(r.items) it where it->>'product_id' = p_id)
  ) then
    raise exception 'Pending direct payment';
  end if;

  update public.jc_products set base_price = p_base where id = p_id;
  update public.jc_prices
  set unit_price = case duration
    when '3 mois (-5%)' then price_3m
    when '6 mois (-10%)' then price_6m
    when '2 ans (Remise)' then round(p_base::numeric * 1.8)::int
    else p_base
  end
  where product_id = p_id;

  insert into jc_private.historical_offer_content_v3(product_id, description, logo_base64, logo_mime, edited_by)
  values (p_id, trim(p_description), p_logo, p_mime, actor)
  on conflict(product_id) do update
    set description = excluded.description,
        logo_base64 = excluded.logo_base64,
        logo_mime = excluded.logo_mime,
        edited_at = now(),
        edited_by = actor;

  next_state := jc_private.historical_offer_state_v3(p_id);
  insert into jc_private.historical_offer_revisions_v3(id, product_id, actor, before_state, after_state)
  values (p_request, p_id, actor, old_state, next_state);
  insert into public.jc_audit(actor, action, entity_id)
  values (actor, 'catalogue.historical_offer_updated', p_request);
  return next_state;
end $save$;

revoke all on function jc_private.save_historical_offer_v4(uuid,text,jsonb,integer,text,text,text,boolean,integer,integer) from public,anon,authenticated;
grant execute on function jc_private.save_historical_offer_v4(uuid,text,jsonb,integer,text,text,text,boolean,integer,integer) to authenticated;

create or replace function public.jc_save_historical_offer_v4(
  p_request uuid,
  p_id text,
  p_expected jsonb,
  p_base integer,
  p_description text,
  p_mime text,
  p_logo text,
  p_confirmed boolean,
  p_discount_3m integer default 5,
  p_discount_6m integer default 10
)
returns jsonb language sql security invoker set search_path='' as $$
  select jc_private.save_historical_offer_v4(
    p_request, p_id, p_expected, p_base, p_description, p_mime, p_logo, p_confirmed, p_discount_3m, p_discount_6m
  )
$$;

revoke all on function public.jc_save_historical_offer_v4(uuid,text,jsonb,integer,text,text,text,boolean,integer,integer) from public,anon,authenticated;
grant execute on function public.jc_save_historical_offer_v4(uuid,text,jsonb,integer,text,text,text,boolean,integer,integer) to authenticated;

-- Atomic batch update for global or per-offer 3-month and 6-month percentages
create or replace function jc_private.apply_global_discounts_v1(
  p_request uuid,
  p_items jsonb,
  p_confirmed boolean
)
returns jsonb language plpgsql security definer set search_path='' as $batch$
declare
  actor uuid := auth.uid();
  item jsonb;
  v_id text;
  v_d3 integer;
  v_d6 integer;
  v_base integer;
  v_p3 integer;
  v_p6 integer;
  old_state jsonb;
  next_state jsonb;
  updated_count integer := 0;
begin
  if actor is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode = '42501';
  end if;
  if p_confirmed is distinct from true or p_request is null or p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 100 then
    raise exception 'Invalid discount batch';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('jc-direct-request', 0));

  for item in select * from jsonb_array_elements(p_items) loop
    v_id := item->>'id';
    v_d3 := (item->>'discount3m')::int;
    v_d6 := (item->>'discount6m')::int;
    if v_id is null or v_id = 'google-one-400' or v_d3 is null or v_d3 not between 0 and 90 or v_d6 is null or v_d6 not between 0 and 90 then
      raise exception 'Invalid discount item';
    end if;

    select base_price into v_base from public.jc_products where id = v_id and base_duration = '1 mois' for update;
    if not found then
      raise exception 'Unknown monthly offer';
    end if;

    perform 1 from public.jc_prices where product_id = v_id order by duration for update;
    old_state := jc_private.historical_offer_state_v3(v_id);
    if old_state is null then raise exception 'Unknown monthly offer'; end if;

    v_p3 := round(v_base::numeric * 3 * (100 - v_d3) / 100)::int;
    v_p6 := round(v_base::numeric * 6 * (100 - v_d6) / 100)::int;
    if v_p3 < 1 or v_p6 < 1 then
      raise exception 'Invalid discounted price';
    end if;

    if exists(
      select 1 from jc_private.direct_requests r
      where r.order_id is null
        and (r.expires_at + interval '7 days' > now() or exists(select 1 from jc_private.direct_proofs pr where pr.request_id = r.id))
        and exists(select 1 from jsonb_array_elements(r.items) it where it->>'product_id' = v_id)
    ) then
      raise exception 'Pending direct payment';
    end if;

    update public.jc_prices
    set unit_price = case duration
      when '3 mois (-5%)' then v_p3
      when '6 mois (-10%)' then v_p6
      else unit_price
    end
    where product_id = v_id and duration in ('3 mois (-5%)', '6 mois (-10%)');

    next_state := jc_private.historical_offer_state_v3(v_id);
    if next_state is distinct from old_state then
      updated_count := updated_count + 1;
    end if;
  end loop;

  insert into public.jc_audit(actor, action, entity_id)
  values (actor, 'catalogue.global_discounts_updated', p_request);

  return jsonb_build_object(
    'updated', updated_count,
    'catalogue', jc_private.historical_catalogue_v3()
  );
end $batch$;

revoke all on function jc_private.apply_global_discounts_v1(uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function jc_private.apply_global_discounts_v1(uuid,jsonb,boolean) to authenticated;

create or replace function public.jc_apply_global_discounts_v1(
  p_request uuid,
  p_items jsonb,
  p_confirmed boolean
)
returns jsonb language sql security invoker set search_path='' as $$
  select jc_private.apply_global_discounts_v1(p_request, p_items, p_confirmed)
$$;

revoke all on function public.jc_apply_global_discounts_v1(uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.jc_apply_global_discounts_v1(uuid,jsonb,boolean) to authenticated;
