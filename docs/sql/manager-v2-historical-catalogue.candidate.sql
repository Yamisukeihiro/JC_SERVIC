-- Independent historical metadata; null logo preserves the bundled original mark.
create table jc_private.historical_offer_content_v3(
 product_id text primary key references public.jc_products(id),
 description text not null check(length(trim(description)) between 10 and 1000),
 logo_base64 text check(logo_base64 is null or length(logo_base64) between 12 and 65536),
 logo_mime text check(logo_mime is null or logo_mime in ('image/png','image/jpeg')),
 edited_at timestamptz not null default now(), edited_by uuid not null references auth.users(id),
 check((logo_base64 is null)=(logo_mime is null))
);
alter table jc_private.historical_offer_content_v3 enable row level security;
revoke all on jc_private.historical_offer_content_v3 from public,anon,authenticated;
-- Historical offer publication: price groups and metadata changed atomically; historical order snapshots untouched.
create table jc_private.historical_offer_revisions_v3(
 id uuid primary key, product_id text not null references public.jc_products(id),
 actor uuid not null references auth.users(id), created_at timestamptz not null default now(),
 before_state jsonb not null, after_state jsonb not null
);
alter table jc_private.historical_offer_revisions_v3 enable row level security;
revoke all on jc_private.historical_offer_revisions_v3 from public,anon,authenticated;
create index historical_offer_revisions_product_idx on jc_private.historical_offer_revisions_v3(product_id,created_at desc);
create function jc_private.historical_offer_state_v3(p_id text) returns jsonb
language sql stable security invoker set search_path='' as $state$
select jsonb_build_object('id',p.id,'name',p.name,'category',p.category,'baseDuration',p.base_duration,'basePrice',p.base_price,'availability',p.availability,'active',p.active,
 'description',c.description,'logo',c.logo_base64,'mime',c.logo_mime,
 'formulas',coalesce((select jsonb_agg(jsonb_build_object('label',q.duration,'months',q.months,'price',q.unit_price,'active',q.active) order by q.months nulls first,q.duration) from public.jc_prices q where q.product_id=p.id),'[]'::jsonb))
from public.jc_products p left join jc_private.historical_offer_content_v3 c on c.product_id=p.id
where p.id=p_id and p.id=any(array['chatgpt','claude','chatgpt-personal','claude-personal','canva','capcut','netflix','prime','iptv','spotify','snapchat','snapchat-annual','airpods-pro-2-standard','airpods-4-standard','airpods-pro-2-premium','airpods-4-premium','google-one-400','nordvpn','icloud-plus','duolingo-premium','notion-business','microsoft-office-365','cursor-pro','pack-cinema','pack-crea','pack-ia'])
$state$;
revoke all on function jc_private.historical_offer_state_v3(text) from public,anon,authenticated;

create function jc_private.historical_catalogue_v3() returns jsonb
language sql stable security definer set search_path='' as $list$
select coalesce(jsonb_agg(jc_private.historical_offer_state_v3(p.id) order by p.id),'[]'::jsonb)
from public.jc_products p where p.id=any(array['chatgpt','claude','chatgpt-personal','claude-personal','canva','capcut','netflix','prime','iptv','spotify','snapchat','snapchat-annual','airpods-pro-2-standard','airpods-4-standard','airpods-pro-2-premium','airpods-4-premium','google-one-400','nordvpn','icloud-plus','duolingo-premium','notion-business','microsoft-office-365','cursor-pro','pack-cinema','pack-crea','pack-ia'])
$list$;
revoke all on function jc_private.historical_catalogue_v3() from public,anon,authenticated;
-- Narrow public read-only projection; never grant anon usage of jc_private.
create function public.jc_historical_catalogue_v3() returns jsonb language sql stable security definer set search_path='' as $$select jc_private.historical_catalogue_v3()$$;
revoke all on function public.jc_historical_catalogue_v3() from public,anon,authenticated;
grant execute on function public.jc_historical_catalogue_v3() to anon,authenticated;

create function jc_private.save_historical_offer_v3(p_request uuid,p_id text,p_expected jsonb,p_base integer,p_description text,p_mime text,p_logo text,p_confirmed boolean)
returns jsonb language plpgsql security definer set search_path='' as $save$
declare actor uuid:=auth.uid(); old_state jsonb; next_state jsonb; old_revision jc_private.historical_offer_revisions_v3%rowtype; img bytea; base_duration text; v_count int;
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_confirmed is distinct from true or p_request is null or p_expected is null or p_id is null or p_base is null or p_base not between 1 and 100000000 or p_description is null or length(trim(p_description)) not between 10 and 1000 or (p_logo is null)<>(p_mime is null) or (p_logo is not null and (p_mime not in ('image/png','image/jpeg') or length(p_logo) not between 12 and 65536 or p_logo !~ '^[A-Za-z0-9+/]+={0,2}$')) then raise exception 'Invalid confirmed update';end if;
 if p_logo is not null then
 img:=decode(p_logo,'base64');
 if octet_length(img) not between 8 and 49152 or (p_mime='image/png' and substring(img from 1 for 8)<>decode('89504e470d0a1a0a','hex')) or (p_mime='image/jpeg' and substring(img from 1 for 3)<>decode('ffd8ff','hex')) then raise exception 'Invalid raster logo';end if;
 end if;
 -- Same lock as direct admission. Preserve quotes throughout the seven-day proof submission window, including expired requests.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('jc-direct-request',0));
 select * into old_revision from jc_private.historical_offer_revisions_v3 where id=p_request;
 if found then
  if old_revision.actor<>actor or old_revision.product_id<>p_id or old_revision.before_state<>p_expected or (old_revision.after_state->>'basePrice')::int<>p_base or old_revision.after_state->>'description'<>trim(p_description) or (old_revision.after_state->>'mime') is distinct from p_mime or (old_revision.after_state->>'logo') is distinct from p_logo then raise exception 'Request already used';end if;
  return old_revision.after_state;
 end if;
 if (select count(*) from jc_private.historical_offer_revisions_v3)>=1000 then raise exception 'Revision capacity';end if;
 perform 1 from public.jc_products where id=p_id for update;
 if not found then raise exception 'Unknown historical offer';end if;
 perform 1 from public.jc_prices where product_id=p_id order by duration for update;
 old_state:=jc_private.historical_offer_state_v3(p_id);
 if old_state is null then raise exception 'Unknown historical offer';end if;
 if old_state is distinct from p_expected then raise exception 'Catalogue conflict' using errcode='40001';end if;
 if (old_state->>'basePrice')::int<>p_base and exists(select 1 from jc_private.direct_requests r where r.order_id is null and (r.expires_at+interval '7 days'>now() or exists(select 1 from jc_private.direct_proofs pr where pr.request_id=r.id)) and exists(select 1 from jsonb_array_elements(r.items) it where it->>'product_id'=p_id)) then raise exception 'Pending direct payment';end if;
 base_duration:=old_state->>'baseDuration';
 if (select count(*) from public.jc_prices where product_id=p_id)<>(case base_duration when '1 mois' then 3 when '1 an' then 2 when '1 article' then 1 when 'Pack' then 1 else -1 end) then raise exception 'Unexpected formula coverage';end if;
 if exists(select 1 from public.jc_prices q where q.product_id=p_id and not (case base_duration when '1 mois' then q.duration in ('1 mois','3 mois (-5%)','6 mois (-10%)') when '1 an' then q.duration in ('1 an (365 jours)','2 ans (Remise)') when '1 article' then q.duration='1 article' when 'Pack' then q.duration='Formule Complète' else false end)) then raise exception 'Unexpected formula labels';end if;
 update public.jc_products set base_price=p_base where id=p_id;
 update public.jc_prices set unit_price=round(p_base::numeric*case duration when '3 mois (-5%)' then 2.85 when '6 mois (-10%)' then 5.4 when '2 ans (Remise)' then 1.8 else 1 end)::int where product_id=p_id;
 insert into jc_private.historical_offer_content_v3(product_id,description,logo_base64,logo_mime,edited_by) values(p_id,trim(p_description),p_logo,p_mime,actor)
 on conflict(product_id) do update set description=excluded.description,logo_base64=excluded.logo_base64,logo_mime=excluded.logo_mime,edited_at=now(),edited_by=actor;
 next_state:=jc_private.historical_offer_state_v3(p_id);
 insert into jc_private.historical_offer_revisions_v3(id,product_id,actor,before_state,after_state) values(p_request,p_id,actor,old_state,next_state);
 insert into public.jc_audit(actor,action,entity_id) values(actor,'catalogue.historical_offer_updated',p_request);
 return next_state;
end $save$;
revoke all on function jc_private.save_historical_offer_v3(uuid,text,jsonb,integer,text,text,text,boolean) from public,anon,authenticated;
grant execute on function jc_private.save_historical_offer_v3(uuid,text,jsonb,integer,text,text,text,boolean) to authenticated;
create function public.jc_save_historical_offer_v3(p_request uuid,p_id text,p_expected jsonb,p_base integer,p_description text,p_mime text,p_logo text,p_confirmed boolean)
returns jsonb language sql security invoker set search_path='' as $$select jc_private.save_historical_offer_v3(p_request,p_id,p_expected,p_base,p_description,p_mime,p_logo,p_confirmed)$$;
revoke all on function public.jc_save_historical_offer_v3(uuid,text,jsonb,integer,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.jc_save_historical_offer_v3(uuid,text,jsonb,integer,text,text,text,boolean) to authenticated;
