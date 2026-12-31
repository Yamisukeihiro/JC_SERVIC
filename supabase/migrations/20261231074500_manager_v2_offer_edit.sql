-- Owner-only atomic update. Keep retired prices available for historical references.
create function jc_private.update_manager_offer_v4(p_id text,p_expected jsonb,p_name text,p_category text,p_formulas jsonb,p_description text,p_mime text,p_logo text,p_publish boolean,p_confirmed boolean)
returns text language plpgsql security definer set search_path='' as $edit$
declare
 actor uuid:=auth.uid();
 prior public.jc_products%rowtype;
 expected jsonb;
 current_prices jsonb;
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_publish is null then raise exception 'Invalid offer content'; end if;
 if p_publish and p_confirmed is distinct from true then
   raise exception 'Explicit confirmation required';
 end if;
 if p_id is null or p_id not like 'manager-%' or p_name is null or length(trim(p_name)) not between 2 and 80 or p_name ~ '[[:cntrl:]]' or p_category is null or p_category not in ('ai','design','streaming','music','office','storage','training','other') or p_formulas is null or jsonb_typeof(p_formulas)<>'array' or jsonb_array_length(p_formulas) not between 1 and 5 or octet_length(p_formulas::text)>1000 then raise exception 'Invalid offer';end if;
 if exists(select 1 from jsonb_array_elements(p_formulas) j where jsonb_typeof(j)<>'object' or not (j ?& array['months','price']) or jsonb_typeof(j->'months')<>'number' or (j->>'months') not in ('1','3','6','12','24') or jsonb_typeof(j->'price')<>'number' or (j->>'price') !~ '^[1-9][0-9]{0,8}$') then raise exception 'Invalid formula';end if;
 if (select count(distinct j->>'months') from jsonb_array_elements(p_formulas) j)<>jsonb_array_length(p_formulas) then raise exception 'Duplicate duration';end if;
 select jsonb_agg(jsonb_build_object('months',(j->>'months')::int,'price',(j->>'price')::int) order by (j->>'months')::int) into expected from jsonb_array_elements(p_formulas) j;
 -- Serialize against creation and the promotion lifecycle, then compare the saved snapshot.
 perform pg_advisory_xact_lock(hashtextextended('jc-manager-offer',0));
 perform pg_advisory_xact_lock(hashtextextended('jc-direct-request',0));
 select * into prior from public.jc_products where id=p_id and active for update;
 if not found then raise exception 'Unknown offer'; end if;
 perform 1 from public.jc_prices where product_id=p_id for update;
 select jsonb_agg(jsonb_build_object('months',months,'price',unit_price) order by months)
 into current_prices from public.jc_prices where product_id=p_id and active;
 if p_expected is distinct from jsonb_build_object(
   'name',prior.name,'category',prior.category,'formulas',current_prices,
   'content',jc_private.manager_offer_content_v2(p_id)) then
   raise exception 'Offer changed' using errcode='PT409';
 end if;
 if exists(select 1 from public.jc_products where id<>p_id and lower(trim(name))=lower(trim(p_name))) then
   raise exception 'Offer name already exists';
 end if;
 if exists(
   select 1 from jc_private.promotion_targets_v33 t
   join jc_private.promotions_v33 p on p.id=t.promotion_id
   join public.jc_prices q on q.product_id=t.product_id and q.duration=t.duration
   where t.product_id=p_id and p.enabled and p.ends_at>clock_timestamp()
   and (not p_publish or not exists(
     select 1 from jsonb_array_elements(expected) f
     where (f->>'months')::int=q.months and (f->>'price')::int=q.unit_price
   ))
 ) then raise exception 'Promotion in progress'; end if;

 -- Keep each (product_id, duration) so past subscriptions still resolve.
 update public.jc_prices q set active=false where q.product_id=p_id and q.active
 and not exists(select 1 from jsonb_array_elements(expected) f where (f->>'months')::int=q.months);
 insert into public.jc_prices(product_id,duration,unit_price,months,active)
 select p_id,(f->>'months')||' mois',(f->>'price')::int,(f->>'months')::int,true
 from jsonb_array_elements(expected) f
 on conflict(product_id,duration) do update set unit_price=excluded.unit_price,active=true;
 update public.jc_products set name=trim(p_name),category=p_category,
   base_duration=(expected->0->>'months')||' mois',base_price=(expected->0->>'price')::int
 where id=p_id;
 return jc_private.save_manager_offer_content_v2(p_id,p_description,p_mime,p_logo,p_publish,p_confirmed);
end $edit$;

create function public.jc_update_manager_offer_v4(p_id text,p_expected jsonb,p_name text,p_category text,p_formulas jsonb,p_description text,p_mime text,p_logo text,p_publish boolean,p_confirmed boolean)
returns text language sql security invoker set search_path='' as $$
 select jc_private.update_manager_offer_v4(p_id,p_expected,p_name,p_category,p_formulas,p_description,p_mime,p_logo,p_publish,p_confirmed)
$$;
revoke all on function jc_private.update_manager_offer_v4(text,jsonb,text,text,jsonb,text,text,text,boolean,boolean) from public,anon,authenticated;
grant execute on function jc_private.update_manager_offer_v4(text,jsonb,text,text,jsonb,text,text,text,boolean,boolean) to authenticated;
revoke all on function public.jc_update_manager_offer_v4(text,jsonb,text,text,jsonb,text,text,text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.jc_update_manager_offer_v4(text,jsonb,text,text,jsonb,text,text,text,boolean,boolean) to authenticated;
