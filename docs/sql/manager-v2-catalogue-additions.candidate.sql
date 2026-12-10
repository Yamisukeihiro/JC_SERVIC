-- Internal subscription references; no Store publication or change to existing prices.
create function jc_private.create_manager_offer_v2(p_request uuid,p_name text,p_category text,p_formulas jsonb)
returns text language plpgsql security definer set search_path='' as $offer$
declare actor uuid:=auth.uid(); v_id text; first_month integer; first_price integer; expected jsonb; prior public.jc_products%rowtype;
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_request is null or p_name is null or length(trim(p_name)) not between 2 and 80 or p_name ~ '[[:cntrl:]]' or p_category is null or p_category not in ('ai','design','streaming','music','office','storage','training','other') or p_formulas is null or jsonb_typeof(p_formulas)<>'array' or jsonb_array_length(p_formulas) not between 1 and 5 or octet_length(p_formulas::text)>1000 then raise exception 'Invalid offer';end if;
 if exists(select 1 from jsonb_array_elements(p_formulas) j where jsonb_typeof(j)<>'object' or not (j ?& array['months','price']) or jsonb_typeof(j->'months')<>'number' or (j->>'months') not in ('1','3','6','12','24') or jsonb_typeof(j->'price')<>'number' or (j->>'price') !~ '^[1-9][0-9]{0,8}$') then raise exception 'Invalid formula';end if;
 if (select count(distinct j->>'months') from jsonb_array_elements(p_formulas) j)<>jsonb_array_length(p_formulas) then raise exception 'Duplicate duration';end if;
 select jsonb_agg(jsonb_build_object('months',(j->>'months')::int,'price',(j->>'price')::int) order by (j->>'months')::int) into expected from jsonb_array_elements(p_formulas) j;
 first_month:=(expected->0->>'months')::int;first_price:=(expected->0->>'price')::int;
 v_id:='manager-'||p_request::text;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('jc-manager-offer',0));
 select * into prior from public.jc_products where id=v_id;
 if found then
  if prior.name<>trim(p_name) or prior.category<>p_category or (select jsonb_agg(jsonb_build_object('months',months,'price',unit_price) order by months) from public.jc_prices where product_id=v_id) is distinct from expected then raise exception 'Request already used';end if;
  return v_id;
 end if;
 if (select count(*) from public.jc_products where id like 'manager-%')>=80 then raise exception 'Internal catalogue capacity';end if;
 if exists(select 1 from public.jc_products where lower(trim(name))=lower(trim(p_name))) then raise exception 'Offer name already exists';end if;
 insert into public.jc_products(id,name,category,base_duration,base_price,active,availability)
 values(v_id,trim(p_name),p_category,first_month::text||' mois',first_price,true,'unknown');
 insert into public.jc_prices(product_id,duration,unit_price,months,active)
 select v_id,(j->>'months')||' mois',(j->>'price')::integer,(j->>'months')::integer,true from jsonb_array_elements(expected) j;
 insert into public.jc_audit(actor,action,entity_id) values(actor,'catalogue.manager_offer_created',p_request);
 return v_id;
end $offer$;
revoke all on function jc_private.create_manager_offer_v2(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function jc_private.create_manager_offer_v2(uuid,text,text,jsonb) to authenticated;
create function public.jc_create_manager_offer_v2(p_request uuid,p_name text,p_category text,p_formulas jsonb)
returns text language sql security invoker set search_path='' as $$select jc_private.create_manager_offer_v2(p_request,p_name,p_category,p_formulas)$$;
revoke all on function public.jc_create_manager_offer_v2(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.jc_create_manager_offer_v2(uuid,text,text,jsonb) to authenticated;

-- Logo data is bounded and raster-only; public reads expose published content only.
create table jc_private.manager_offer_content_v2(
 product_id text primary key references public.jc_products(id),
 description text not null check(length(trim(description)) between 10 and 1000),
 logo_base64 text not null check(length(logo_base64) between 12 and 65536),
 logo_mime text not null check(logo_mime in ('image/png','image/jpeg')),
 published_at timestamptz,
 edited_at timestamptz not null default now(),
 edited_by uuid not null references auth.users(id)
);
alter table jc_private.manager_offer_content_v2 enable row level security;
revoke all on jc_private.manager_offer_content_v2 from public,anon,authenticated;

-- Prevent internal references from being accidentally enabled for direct public checkout.
create function jc_private.guard_manager_offer_publication_v2() returns trigger
language plpgsql security invoker set search_path='' as $guard$
begin
 if new.id like 'manager-%' and new.availability='available' and not exists(select 1 from jc_private.manager_offer_content_v2 where product_id=new.id and published_at is not null) then raise exception 'Internal offer requires Store publication workflow';end if;
 return new;
end $guard$;
revoke all on function jc_private.guard_manager_offer_publication_v2() from public,anon,authenticated;
create trigger guard_manager_offer_publication_v2 before insert or update on public.jc_products
for each row execute function jc_private.guard_manager_offer_publication_v2();

create or replace function jc_private.jc_catalogue_candidate_preview() returns jsonb
 language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501'; end if;
 -- A single SQL statement observes products, active prices and latest drafts consistently.
 with latest as (
  select distinct on(product_id,duration) product_id,duration,revision,base_price,proposed_price
  from jc_private.price_draft_revisions order by product_id,duration,revision desc
 ), rows as (
  select p.product_id,p.duration,p.months,p.active,p.unit_price as live_price,
   case when d.proposed_price is not null then d.proposed_price else p.unit_price end as candidate_price,
   coalesce(d.revision,0) as revision,
   coalesce(d.proposed_price is not null and d.base_price<>p.unit_price,false) as conflict
  from public.jc_prices p left join latest d on d.product_id=p.product_id and d.duration=p.duration where p.product_id not like 'manager-%'
 ), products as (
  select id,name,category,base_duration,base_price,active,availability from public.jc_products where id not like 'manager-%'
 )
 select jsonb_build_object(
  'products',coalesce((select jsonb_agg(to_jsonb(d) order by id) from products d),'[]'::jsonb),
  'prices',coalesce((select jsonb_agg(to_jsonb(r) order by product_id,duration) from rows r),'[]'::jsonb),
  'parentId',(select id from jc_private.catalogue_candidates order by version desc limit 1)
 ) into result;
 return result;
end $$;

create or replace function jc_private.jc_create_catalogue_candidate(p_request uuid,p_expected jsonb,p_reason text) returns uuid
 language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); current_snapshot jsonb; prior jc_private.catalogue_candidates%rowtype; v_parent uuid;
begin
 if v_actor is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if p_request is null or p_expected is null or jsonb_typeof(p_expected)<>'object' or p_reason is null or length(trim(p_reason)) not between 3 and 240 then raise exception 'Invalid candidate';end if;
 -- Serialize snapshots and draft writes in a fixed order; do not mutate any live row.
 lock table jc_private.catalogue_candidates in share row exclusive mode;
 select * into prior from jc_private.catalogue_candidates where id=p_request;
 if found then
  if prior.actor=v_actor and prior.reason=trim(p_reason) and prior.snapshot=p_expected then return prior.id;end if;
  raise exception 'Request already used';
 end if;
 lock table public.jc_products in share mode;
 lock table public.jc_prices in share mode;
 lock table jc_private.price_draft_revisions in share mode;
 current_snapshot:=jc_private.jc_catalogue_candidate_preview();
 if current_snapshot is distinct from p_expected then raise exception 'Candidate conflict' using errcode='40001';end if;
 if jsonb_array_length(current_snapshot->'products')<>26 or jsonb_array_length(current_snapshot->'prices')<>66 then raise exception 'Catalogue coverage changed';end if;
 if exists(select 1 from jsonb_array_elements(current_snapshot->'prices') r where (r->>'conflict')::boolean) then raise exception 'Stale draft';end if;
 if not exists(select 1 from jsonb_array_elements(current_snapshot->'prices') r where (r->>'candidate_price')::int<>(r->>'live_price')::int) then raise exception 'No proposed change';end if;
 -- V1 is tied to the exact reference set and duration policy. Future catalogue
 -- expansion requires a reviewed migration, never silent acceptance of new IDs.
 if exists (
  select 1 from public.jc_products p where p.id not like 'manager-%' and (p.id<>all(array['chatgpt','claude','chatgpt-personal','claude-personal','canva','capcut','netflix','prime','iptv','spotify','snapchat','snapchat-annual','airpods-pro-2-standard','airpods-4-standard','airpods-pro-2-premium','airpods-4-premium','google-one-400','nordvpn','icloud-plus','duolingo-premium','notion-business','microsoft-office-365','cursor-pro','pack-cinema','pack-crea','pack-ia']::text[])
  or p.base_duration not in ('1 mois','1 an','1 article','Pack')
  or (select count(*) from public.jc_prices q where q.product_id=p.id)<>case p.base_duration when '1 mois' then 3 when '1 an' then 2 else 1 end)
 ) then raise exception 'Catalogue coverage changed';end if;
 if exists (
  with rules as (
   select p.id,p.base_price,r.*,
    case p.base_duration when '1 an' then '1 an (365 jours)' when 'Pack' then 'Formule Complète' else p.base_duration end as base_label,
    case
     when p.base_duration='1 mois' and r.duration='1 mois' then 1::numeric
     when p.base_duration='1 mois' and r.duration='3 mois (-5%)' then 2.85
     when p.base_duration='1 mois' and r.duration='6 mois (-10%)' then 5.4
     when p.base_duration='1 an' and r.duration='1 an (365 jours)' then 1
     when p.base_duration='1 an' and r.duration='2 ans (Remise)' then 1.8
     when p.base_duration='1 article' and r.duration='1 article' then 1
     when p.base_duration='Pack' and r.duration='Formule Complète' then 1
    end as multiplier,
    case r.duration when '1 mois' then 1 when '3 mois (-5%)' then 3 when '6 mois (-10%)' then 6 when '1 an (365 jours)' then 12 when '2 ans (Remise)' then 24 else null end as expected_months
   from jsonb_to_recordset(current_snapshot->'prices') as r(product_id text,duration text,months integer,live_price integer,candidate_price integer)
   join public.jc_products p on p.id=r.product_id
  )
  select 1 from rules r left join rules b on b.id=r.id and b.duration=r.base_label
  where r.multiplier is null or b.id is null or r.months is distinct from r.expected_months
   or r.live_price::numeric<>round(r.base_price*r.multiplier)
   or r.candidate_price::numeric<>round(b.candidate_price*r.multiplier)
 ) then raise exception 'Inconsistent candidate formulas';end if;
 v_parent:=(current_snapshot->>'parentId')::uuid;
 insert into jc_private.catalogue_candidates(id,actor,reason,parent_id,snapshot) values(p_request,v_actor,trim(p_reason),v_parent,current_snapshot);
 insert into public.jc_audit(actor,action,entity_id) values(v_actor,'catalogue.candidate_created',p_request);
 return p_request;
end $$;


create function jc_private.save_manager_offer_content_v2(p_id text,p_description text,p_mime text,p_logo text,p_publish boolean,p_confirmed boolean)
returns text language plpgsql security definer set search_path='' as $content$
declare actor uuid:=auth.uid(); img bytea; prior jc_private.manager_offer_content_v2%rowtype;
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_id is null or p_id not like 'manager-%' or p_description is null or length(trim(p_description)) not between 10 and 1000 or p_mime is null or p_mime not in ('image/png','image/jpeg') or p_logo is null or length(p_logo) not between 12 and 65536 or p_logo !~ '^[A-Za-z0-9+/]+={0,2}$' or p_publish is null then raise exception 'Invalid offer content';end if;
 if p_publish and p_confirmed is distinct from true then raise exception 'Explicit confirmation required';end if;
 img:=decode(p_logo,'base64');
 if octet_length(img) not between 8 and 49152 or (p_mime='image/png' and substring(img from 1 for 8)<>decode('89504e470d0a1a0a','hex')) or (p_mime='image/jpeg' and substring(img from 1 for 3)<>decode('ffd8ff','hex')) then raise exception 'Invalid raster logo';end if;
 perform 1 from public.jc_products where id=p_id and active for update;
 if not found then raise exception 'Unknown offer';end if;
 if p_publish and not exists(select 1 from public.jc_prices where product_id=p_id and active) then raise exception 'No active formula';end if;
 select * into prior from jc_private.manager_offer_content_v2 where product_id=p_id;
 insert into jc_private.manager_offer_content_v2(product_id,description,logo_base64,logo_mime,published_at,edited_by)
 values(p_id,trim(p_description),p_logo,p_mime,case when p_publish then coalesce(prior.published_at,now()) end,actor)
 on conflict(product_id) do update set description=excluded.description,logo_base64=excluded.logo_base64,logo_mime=excluded.logo_mime,published_at=excluded.published_at,edited_at=now(),edited_by=actor;
 update public.jc_products set availability=case when p_publish then 'available' else 'unknown' end where id=p_id;
 insert into public.jc_audit(actor,action,entity_id) values(actor,case when p_publish then 'catalogue.manager_offer_published' else 'catalogue.manager_offer_draft' end,substring(p_id from 9)::uuid);
 return p_id;
end $content$;
revoke all on function jc_private.save_manager_offer_content_v2(text,text,text,text,boolean,boolean) from public,anon,authenticated;
grant execute on function jc_private.save_manager_offer_content_v2(text,text,text,text,boolean,boolean) to authenticated;
create function public.jc_save_manager_offer_content_v2(p_id text,p_description text,p_mime text,p_logo text,p_publish boolean,p_confirmed boolean)
returns text language sql security invoker set search_path='' as $$select jc_private.save_manager_offer_content_v2(p_id,p_description,p_mime,p_logo,p_publish,p_confirmed)$$;
revoke all on function public.jc_save_manager_offer_content_v2(text,text,text,text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.jc_save_manager_offer_content_v2(text,text,text,text,boolean,boolean) to authenticated;

create function jc_private.manager_offer_content_v2(p_id text) returns jsonb
language plpgsql stable security definer set search_path='' as $read$
declare r jsonb;
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 select jsonb_build_object('description',description,'logo',logo_base64,'mime',logo_mime,'published',published_at is not null) into r from jc_private.manager_offer_content_v2 where product_id=p_id;
 return r;
end $read$;
revoke all on function jc_private.manager_offer_content_v2(text) from public,anon,authenticated;
grant execute on function jc_private.manager_offer_content_v2(text) to authenticated;
create function public.jc_manager_offer_content_v2(p_id text) returns jsonb
language sql stable security invoker set search_path='' as $$select jc_private.manager_offer_content_v2(p_id)$$;
revoke all on function public.jc_manager_offer_content_v2(text) from public,anon,authenticated;
grant execute on function public.jc_manager_offer_content_v2(text) to authenticated;

-- Deliberately public read-only projection; no customer, draft, staff, or account data.
create function public.jc_public_manager_offers_v2() returns jsonb
language sql stable security definer set search_path='' as $public$
select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'category',p.category,'description',c.description,'logo',c.logo_base64,'mime',c.logo_mime,'formulas',f.formulas) order by p.name,p.id),'[]'::jsonb)
from public.jc_products p join jc_private.manager_offer_content_v2 c on c.product_id=p.id
join lateral(select jsonb_agg(jsonb_build_object('label',q.duration,'months',q.months,'price',q.unit_price) order by q.months) as formulas from public.jc_prices q where q.product_id=p.id and q.active) f on f.formulas is not null
where p.id like 'manager-%' and p.active and p.availability='available' and c.published_at is not null
$public$;
revoke all on function public.jc_public_manager_offers_v2() from public,anon,authenticated;
grant execute on function public.jc_public_manager_offers_v2() to anon,authenticated;
