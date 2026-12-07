-- Immutable, private candidate snapshots; intentionally no activation/publication RPC.
begin;
create table jc_private.catalogue_candidates (
 id uuid primary key,
 actor uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 reason text not null check(length(trim(reason)) between 3 and 240),
 parent_id uuid references jc_private.catalogue_candidates(id),
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object')
);
alter table jc_private.catalogue_candidates enable row level security;
revoke all on jc_private.catalogue_candidates from public,anon,authenticated;
create index catalogue_candidate_actor_idx on jc_private.catalogue_candidates(actor);
create index catalogue_candidate_parent_idx on jc_private.catalogue_candidates(parent_id);
create function jc_private.jc_catalogue_candidate_preview() returns jsonb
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
  from public.jc_prices p left join latest d on d.product_id=p.product_id and d.duration=p.duration
 ), products as (
  select id,name,category,base_duration,base_price,active,availability from public.jc_products
 )
 select jsonb_build_object(
  'products',coalesce((select jsonb_agg(to_jsonb(d) order by id) from products d),'[]'::jsonb),
  'prices',coalesce((select jsonb_agg(to_jsonb(r) order by product_id,duration) from rows r),'[]'::jsonb),
  'parentId',(select id from jc_private.catalogue_candidates order by created_at desc,id desc limit 1)
 ) into result;
 return result;
end $$;
create function jc_private.jc_create_catalogue_candidate(p_request uuid,p_expected jsonb,p_reason text) returns uuid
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
 v_parent:=(current_snapshot->>'parentId')::uuid;
 insert into jc_private.catalogue_candidates(id,actor,reason,parent_id,snapshot) values(p_request,v_actor,trim(p_reason),v_parent,current_snapshot);
 insert into public.jc_audit(actor,action,entity_id) values(v_actor,'catalogue.candidate_created',p_request);
 return p_request;
end $$;
create function jc_private.jc_catalogue_candidate_history() returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'createdAt',c.created_at,'reason',c.reason,'parentId',c.parent_id,'changes',(select count(*) from jsonb_array_elements(c.snapshot->'prices') r where (r->>'candidate_price')::int<>(r->>'live_price')::int)) order by c.created_at desc,c.id desc),'[]'::jsonb)
 into result from (select * from jc_private.catalogue_candidates order by created_at desc,id desc limit 30)c;
 return result;
end $$;
create function jc_private.jc_catalogue_candidate_read(p_id uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 select snapshot into result from jc_private.catalogue_candidates where id=p_id;
 if result is null then raise exception 'Unknown candidate';end if;return result;
end $$;
revoke all on function jc_private.jc_catalogue_candidate_preview(),jc_private.jc_create_catalogue_candidate(uuid,jsonb,text),jc_private.jc_catalogue_candidate_history(),jc_private.jc_catalogue_candidate_read(uuid) from public,anon,authenticated;
grant execute on function jc_private.jc_catalogue_candidate_preview(),jc_private.jc_create_catalogue_candidate(uuid,jsonb,text),jc_private.jc_catalogue_candidate_history(),jc_private.jc_catalogue_candidate_read(uuid) to authenticated;
create function public.jc_catalogue_candidate_preview() returns jsonb language sql security invoker set search_path='' as $$select jc_private.jc_catalogue_candidate_preview()$$;
create function public.jc_create_catalogue_candidate(p_request uuid,p_expected jsonb,p_reason text) returns uuid language sql security invoker set search_path='' as $$select jc_private.jc_create_catalogue_candidate(p_request,p_expected,p_reason)$$;
create function public.jc_catalogue_candidate_history() returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.jc_catalogue_candidate_history()$$;
create function public.jc_catalogue_candidate_read(p_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.jc_catalogue_candidate_read(p_id)$$;
revoke all on function public.jc_catalogue_candidate_preview(),public.jc_create_catalogue_candidate(uuid,jsonb,text),public.jc_catalogue_candidate_history(),public.jc_catalogue_candidate_read(uuid) from public,anon,authenticated;
grant execute on function public.jc_catalogue_candidate_preview(),public.jc_create_catalogue_candidate(uuid,jsonb,text),public.jc_catalogue_candidate_history(),public.jc_catalogue_candidate_read(uuid) to authenticated;
commit;
