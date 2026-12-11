-- Candidate only: do not apply to hosted Supabase until checkout and UI are integrated.
create table jc_private.promotions_v33 (
 id uuid primary key,
 name text not null check (length(name) between 1 and 120 and name=trim(name)),
 enabled boolean not null default false,
 starts_at timestamptz not null,
 ends_at timestamptz not null check (ends_at>starts_at),
 discount_kind text not null check (discount_kind in ('percent','fixed')),
 discount_value integer not null check (discount_value>0 and (discount_kind='percent' and discount_value<=99 or discount_kind='fixed' and discount_value<999999999)),
 version integer not null check(version>0),
 updated_at timestamptz not null default now(),
 updated_by uuid not null references auth.users(id)
);
create table jc_private.promotion_targets_v33 (
 promotion_id uuid not null references jc_private.promotions_v33(id),
 product_id text not null,
 duration text not null,
 primary key(promotion_id,product_id,duration)
);
create index promotion_targets_v33_formula_idx on jc_private.promotion_targets_v33(product_id,duration);
create table jc_private.promotion_revisions_v33 (
 request_id uuid primary key,
 promotion_id uuid not null references jc_private.promotions_v33(id),
 actor uuid not null references auth.users(id),
 version integer not null,
 payload jsonb not null,
 snapshot jsonb not null,
 created_at timestamptz not null default now(),
 unique(promotion_id,version)
);
alter table jc_private.promotions_v33 enable row level security;
alter table jc_private.promotion_targets_v33 enable row level security;
alter table jc_private.promotion_revisions_v33 enable row level security;
revoke all on jc_private.promotions_v33,jc_private.promotion_targets_v33,jc_private.promotion_revisions_v33 from public,anon,authenticated;

create function jc_private.promotion_price_v33(p_regular integer,p_kind text,p_value integer)
returns integer language sql immutable set search_path='' as $$
 select case when p_regular between 1 and 999999999 and p_value>0 and
 ((p_kind='percent' and p_value<=99) or (p_kind='fixed' and p_value<999999999))
 then case when s between 1 and p_regular-1 then (p_regular-s)::integer else null end else null end
 from (select case p_kind when 'percent' then round(p_regular::numeric*p_value/100) when 'fixed' then p_value::numeric else null end as s) q
$$;
revoke all on function jc_private.promotion_price_v33(integer,text,integer) from public,anon,authenticated;

create function jc_private.promotion_snapshot_v33(p_id uuid)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',p.id,'name',p.name,'enabled',p.enabled,'startsAt',p.starts_at,'endsAt',p.ends_at,'discount',jsonb_build_object('kind',p.discount_kind,'value',p.discount_value),'version',p.version,
 'targets',coalesce((select jsonb_agg(jsonb_build_object('productId',t.product_id,'duration',t.duration) order by t.product_id,t.duration) from jc_private.promotion_targets_v33 t where t.promotion_id=p.id),'[]'::jsonb))
 from jc_private.promotions_v33 p where p.id=p_id
$$;
revoke all on function jc_private.promotion_snapshot_v33(uuid) from public,anon,authenticated;

create function public.jc_save_promotion_v33(p_request uuid,p_id uuid,p_expected_version integer,p_name text,p_enabled boolean,p_starts timestamptz,p_ends timestamptz,p_kind text,p_value integer,p_targets jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); v_id uuid; prior jc_private.promotion_revisions_v33%rowtype; cur jc_private.promotions_v33%rowtype; payload jsonb; canonical jsonb; snap jsonb; v_version integer;
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 if p_request is null or p_id is null or p_expected_version is null or p_expected_version<0 or p_name is null or length(trim(p_name)) not between 1 and 120 or p_name~'[[:cntrl:]]' or p_enabled is null or p_starts is null or p_ends is null or not isfinite(p_starts) or not isfinite(p_ends) or p_starts>=p_ends or p_kind is null or p_kind not in ('percent','fixed') or p_value is null or p_value<1 or (p_kind='percent' and p_value>99) or (p_kind='fixed' and p_value>=999999999) then raise exception 'Invalid promotion';end if;
 if p_targets is null or jsonb_typeof(p_targets)<>'array' or octet_length(p_targets::text)>100000 then raise exception 'Invalid targets';end if;
 if jsonb_array_length(p_targets) not between 1 and 500 then raise exception 'Invalid targets';end if;
 if exists(select 1 from jsonb_array_elements(p_targets) t where jsonb_typeof(t)<>'object' or jsonb_typeof(t->'productId') is distinct from 'string' or jsonb_typeof(t->'duration') is distinct from 'string' or length(t->>'productId') not between 1 and 128 or length(t->>'duration') not between 1 and 128) then raise exception 'Invalid targets';end if;
 if (select count(distinct (t->>'productId',t->>'duration')) from jsonb_array_elements(p_targets) t)<>jsonb_array_length(p_targets) then raise exception 'Duplicate targets';end if;
 select jsonb_agg(jsonb_build_object('productId',t->>'productId','duration',t->>'duration') order by t->>'productId',t->>'duration') into canonical from jsonb_array_elements(p_targets) t;
 payload:=jsonb_build_object('id',p_id,'version',p_expected_version,'name',trim(p_name),'enabled',p_enabled,'starts',p_starts,'ends',p_ends,'kind',p_kind,'value',p_value,'targets',canonical);
 -- Same lock will serialize promotion writes and checkout admission when integrated.
 perform pg_advisory_xact_lock(hashtextextended('jc-direct-request',0));
 select * into prior from jc_private.promotion_revisions_v33 where request_id=p_request;
 if found then
  if prior.actor<>actor or prior.payload<>payload then raise exception 'Request already used';end if;
  return prior.snapshot;
 end if;
 select * into cur from jc_private.promotions_v33 where id=p_id for update;
 if found then
  if cur.version<>p_expected_version then raise exception 'Promotion changed';end if;
  v_version:=cur.version+1;
 else
  if p_expected_version<>0 then raise exception 'Promotion changed';end if;
  v_version:=1;
 end if;
 -- Disabled campaigns can be edited even after a formula is retired; enabling requires valid saleable formulas.
 if p_enabled then
  perform q.product_id from public.jc_prices q join public.jc_products d on d.id=q.product_id join jsonb_array_elements(canonical) t on q.product_id=t->>'productId' and q.duration=t->>'duration' order by q.product_id,q.duration for share of q,d;
  if exists(select 1 from jsonb_array_elements(canonical) t left join public.jc_prices q on q.product_id=t->>'productId' and q.duration=t->>'duration' left join public.jc_products d on d.id=q.product_id where q.product_id is null or not q.active or not d.active or d.availability is distinct from 'available' or jc_private.promotion_price_v33(q.unit_price,p_kind,p_value) is null) then raise exception 'Unavailable or invalid promotion formula';end if;
 end if;
 -- Limit total active/scheduled campaigns to keep public projection bounded.
 if p_enabled and p_ends>now() and (select count(*) from jc_private.promotions_v33 p where p.enabled and p.ends_at>now() and p.id<>p_id)>=100 then raise exception 'Promotion limit';end if;
 insert into jc_private.promotions_v33(id,name,enabled,starts_at,ends_at,discount_kind,discount_value,version,updated_by)
 values(p_id,trim(p_name),p_enabled,p_starts,p_ends,p_kind,p_value,v_version,actor)
 on conflict(id) do update set name=excluded.name,enabled=excluded.enabled,starts_at=excluded.starts_at,ends_at=excluded.ends_at,discount_kind=excluded.discount_kind,discount_value=excluded.discount_value,version=excluded.version,updated_at=now(),updated_by=actor;
 delete from jc_private.promotion_targets_v33 where promotion_id=p_id;
 insert into jc_private.promotion_targets_v33(promotion_id,product_id,duration) select p_id,t->>'productId',t->>'duration' from jsonb_array_elements(canonical) t;
 snap:=jc_private.promotion_snapshot_v33(p_id);
 insert into jc_private.promotion_revisions_v33(request_id,promotion_id,actor,version,payload,snapshot) values(p_request,p_id,actor,v_version,payload,snap);
 return snap;
end $$;
revoke all on function public.jc_save_promotion_v33(uuid,uuid,integer,text,boolean,timestamptz,timestamptz,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.jc_save_promotion_v33(uuid,uuid,integer,text,boolean,timestamptz,timestamptz,text,integer,jsonb) to authenticated;

create function public.jc_list_promotions_v33()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jc_private.promotion_snapshot_v33(p.id) order by p.updated_at desc,p.id) from (select * from jc_private.promotions_v33 order by updated_at desc,id limit 500) p),'[]'::jsonb);
end $$;
revoke all on function public.jc_list_promotions_v33() from public,anon,authenticated;
grant execute on function public.jc_list_promotions_v33() to authenticated;

create function public.jc_promotion_history_v33(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Owner required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(r.snapshot order by r.version desc) from (select snapshot,version from jc_private.promotion_revisions_v33 where promotion_id=p_id order by version desc limit 100) r),'[]'::jsonb);
end $$;
revoke all on function public.jc_promotion_history_v33(uuid) from public,anon,authenticated;
grant execute on function public.jc_promotion_history_v33(uuid) to authenticated;

-- Internal quote is shared by future checkout integration and public projection.
create function jc_private.effective_promotion_v33(p_product text,p_duration text,p_regular integer,p_now timestamptz)
returns table(promotion_id uuid,promotion_name text,price integer,ends_at timestamptz)
language sql stable set search_path='' as $$
 select p.id,p.name,v.price,p.ends_at from jc_private.promotions_v33 p join jc_private.promotion_targets_v33 t on t.promotion_id=p.id
 cross join lateral (select jc_private.promotion_price_v33(p_regular,p.discount_kind,p.discount_value) as price) v
 where t.product_id=p_product and t.duration=p_duration and p.enabled and p.starts_at<=p_now and p.ends_at>p_now and v.price is not null
 order by v.price,p.id limit 1
$$;
revoke all on function jc_private.effective_promotion_v33(text,text,integer,timestamptz) from public,anon,authenticated;

create function public.jc_public_promotions_v33()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('productId',q.product_id,'duration',q.duration,'regularPrice',q.unit_price,'price',v.price,'promotionId',v.promotion_id,'promotionName',v.promotion_name,'endsAt',v.ends_at) order by q.product_id,q.duration),'[]'::jsonb)
 from public.jc_prices q join public.jc_products d on d.id=q.product_id
 cross join lateral jc_private.effective_promotion_v33(q.product_id,q.duration,q.unit_price,now()) v
 where q.active and d.active and d.availability='available'
$$;
revoke all on function public.jc_public_promotions_v33() from public,anon,authenticated;
grant execute on function public.jc_public_promotions_v33() to anon,authenticated;
