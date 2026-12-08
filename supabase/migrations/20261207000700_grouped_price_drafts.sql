-- Atomic private draft preparation. Live prices are never updated.
begin;
create table jc_private.price_draft_batches(
 request_id uuid primary key, actor uuid not null references auth.users(id),
 product_id text not null references public.jc_products(id),
 proposed_base integer not null check(proposed_base>0), expected jsonb not null,
 reason text not null check(length(trim(reason)) between 3 and 240),
 result jsonb not null, created_at timestamptz not null default now()
);
alter table jc_private.price_draft_batches enable row level security;
revoke all on jc_private.price_draft_batches from public,anon,authenticated;
create index price_batch_actor_idx on jc_private.price_draft_batches(actor);
create index price_batch_product_idx on jc_private.price_draft_batches(product_id);
create function jc_private.jc_save_price_group(p_request uuid,p_product text,p_base integer,p_expected jsonb,p_reason text)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=auth.uid(); prior jc_private.price_draft_batches%rowtype; kind text; labels text[];
 r record; e record; last_revision integer; last_price integer; last_base integer; target numeric; changed integer:=0; answer jsonb;
begin
 if actor_id is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if p_request is null or p_product is null or p_base is null or p_base<1 or p_reason is null or length(trim(p_reason)) not between 3 and 240 or p_expected is null or jsonb_typeof(p_expected)<>'array' then raise exception 'Invalid price group';end if;
 if jsonb_array_length(p_expected) not between 1 and 3 or octet_length(p_expected::text)>3000 then raise exception 'Invalid expected formulas';end if;
 perform pg_advisory_xact_lock(hashtextextended('jc-price-batch:'||p_request::text,0));
 select * into prior from jc_private.price_draft_batches where request_id=p_request;
 if found then
  if prior.actor=actor_id and prior.product_id=p_product and prior.proposed_base=p_base and prior.expected=p_expected and prior.reason=trim(p_reason) then return prior.result;end if;
  raise exception 'Request already used';
 end if;
 select base_duration into kind from public.jc_products where id=p_product for share;
 if not found then raise exception 'Unknown product';end if;
 labels:=case kind when '1 mois' then array['1 mois','3 mois (-5%)','6 mois (-10%)'] when '1 an' then array['1 an (365 jours)','2 ans (Remise)'] when '1 article' then array['1 article'] when 'Pack' then array['Formule Complète'] else null end;
 if labels is null or jsonb_array_length(p_expected)<>cardinality(labels) then raise exception 'Invalid formula coverage';end if;
 -- Lock all formula rows in a deterministic order before inspecting revisions.
 perform duration from public.jc_prices where product_id=p_product order by duration for update;
 if (select count(*) from public.jc_prices where product_id=p_product)<>cardinality(labels) or exists(select 1 from public.jc_prices where product_id=p_product and not(duration=any(labels))) then raise exception 'Invalid formula coverage';end if;
 if (select count(distinct x.duration) from jsonb_to_recordset(p_expected) as x(duration text,revision int,live_price int))<>cardinality(labels) then raise exception 'Invalid expected formulas';end if;
 for r in select duration,unit_price from public.jc_prices where product_id=p_product order by duration loop
  select x.* into e from jsonb_to_recordset(p_expected) as x(duration text,revision int,live_price int) where x.duration=r.duration;
  if not found then raise exception 'Invalid expected formulas';end if;
  select revision,proposed_price,base_price into last_revision,last_price,last_base from jc_private.price_draft_revisions where product_id=p_product and duration=r.duration order by revision desc limit 1;
  last_revision:=coalesce(last_revision,0);
  if e.revision is distinct from last_revision or e.live_price is distinct from r.unit_price then raise exception 'Draft conflict' using errcode='40001';end if;
  target:=round(p_base::numeric*case r.duration when '3 mois (-5%)' then 2.85 when '6 mois (-10%)' then 5.4 when '2 ans (Remise)' then 1.8 else 1 end);
  if target>2147483647 then raise exception 'Proposed price too high';end if;
  if target=r.unit_price then
   if last_price is not null then
    perform jc_private.jc_save_price_draft(gen_random_uuid(),p_product,r.duration,last_revision,r.unit_price,null,trim(p_reason));changed:=changed+1;
   end if;
  elsif last_price is distinct from target::int or last_base is distinct from r.unit_price then
   perform jc_private.jc_save_price_draft(gen_random_uuid(),p_product,r.duration,last_revision,r.unit_price,target::int,trim(p_reason));changed:=changed+1;
  end if;
 end loop;
 answer:=jsonb_build_object('changed',changed);
 insert into jc_private.price_draft_batches(request_id,actor,product_id,proposed_base,expected,reason,result) values(p_request,actor_id,p_product,p_base,p_expected,trim(p_reason),answer);
 insert into public.jc_audit(actor,action,entity_id) values(actor_id,'price_draft.group_prepared',p_request);
 return answer;
end $$;
revoke all on function jc_private.jc_save_price_group(uuid,text,integer,jsonb,text) from public,anon,authenticated;
grant execute on function jc_private.jc_save_price_group(uuid,text,integer,jsonb,text) to authenticated;
create function public.jc_save_price_group(p_request uuid,p_product text,p_base integer,p_expected jsonb,p_reason text) returns jsonb language sql security invoker set search_path='' as $$ select jc_private.jc_save_price_group(p_request,p_product,p_base,p_expected,p_reason) $$;
revoke all on function public.jc_save_price_group(uuid,text,integer,jsonb,text) from public,anon,authenticated;
grant execute on function public.jc_save_price_group(uuid,text,integer,jsonb,text) to authenticated;
commit;
