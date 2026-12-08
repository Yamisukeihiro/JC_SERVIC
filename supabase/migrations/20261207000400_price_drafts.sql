-- Private, append-only draft revisions. No publication RPC and no change to live prices.
begin;
create table jc_private.price_draft_revisions (
 request_id uuid primary key,
 product_id text not null,
 duration text not null,
 revision integer not null check(revision>0),
 base_price integer not null check(base_price>0),
 proposed_price integer check(proposed_price>0),
 reason text not null check(length(trim(reason)) between 3 and 240),
 actor uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 foreign key(product_id,duration) references public.jc_prices(product_id,duration),
 unique(product_id,duration,revision)
);
alter table jc_private.price_draft_revisions enable row level security;
revoke all on jc_private.price_draft_revisions from public,anon,authenticated;
create index price_draft_actor_idx on jc_private.price_draft_revisions(actor);
create function jc_private.jc_price_draft_history(p_product text,p_duration text) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then
  raise exception 'Access denied' using errcode='42501';
 end if;
 select jsonb_build_object('activePrice',p.unit_price,'active',p.active,'history',coalesce((
  select jsonb_agg(jsonb_build_object('revision',d.revision,'basePrice',d.base_price,'proposedPrice',d.proposed_price,'reason',d.reason,'createdAt',d.created_at) order by d.revision desc)
  from (select * from jc_private.price_draft_revisions r where r.product_id=p.product_id and r.duration=p.duration order by r.revision desc limit 50) d
 ),'[]'::jsonb)) into result from public.jc_prices p where p.product_id=p_product and p.duration=p_duration;
 if result is null then raise exception 'Unknown price'; end if;
 return result;
end $$;
create function jc_private.jc_save_price_draft(p_request uuid,p_product text,p_duration text,p_expected_revision integer,p_expected_price integer,p_proposed_price integer,p_reason text) returns integer
 language plpgsql security definer set search_path='' as $$
declare live_price integer; last_revision integer; previous_price integer; prior jc_private.price_draft_revisions%rowtype; v_actor uuid:=auth.uid();
begin
 if v_actor is null or coalesce(jc_private.staff_role(),'')<>'owner' then
  raise exception 'Access denied' using errcode='42501';
 end if;
 if p_request is null or p_expected_revision is null or p_expected_revision<0 or p_expected_price is null or p_expected_price<1
   or (p_proposed_price is not null and p_proposed_price<1) or p_reason is null or length(trim(p_reason)) not between 3 and 240
 then raise exception 'Invalid draft'; end if;
 -- Serialise revisions for each existing formula, without altering the price row.
 select p.unit_price into live_price from public.jc_prices p where p.product_id=p_product and p.duration=p_duration for update;
 if not found then raise exception 'Unknown price'; end if;
 select * into prior from jc_private.price_draft_revisions where request_id=p_request;
 if found then
  if prior.actor=v_actor and prior.product_id=p_product and prior.duration=p_duration and prior.revision=p_expected_revision+1
   and prior.base_price=p_expected_price and prior.proposed_price is not distinct from p_proposed_price and prior.reason=trim(p_reason)
  then return prior.revision; end if;
  raise exception 'Request already used';
 end if;
 select revision,proposed_price into last_revision,previous_price from jc_private.price_draft_revisions where product_id=p_product and duration=p_duration order by revision desc limit 1;
 last_revision:=coalesce(last_revision,0);
 if p_expected_revision<>last_revision or p_expected_price<>live_price then raise exception 'Draft conflict' using errcode='40001'; end if;
 if p_proposed_price is null and previous_price is null then raise exception 'No draft to discard'; end if;
 if p_proposed_price=live_price then raise exception 'Proposed price equals active price'; end if;
 insert into jc_private.price_draft_revisions(request_id,product_id,duration,revision,base_price,proposed_price,reason,actor)
 values(p_request,p_product,p_duration,last_revision+1,live_price,p_proposed_price,trim(p_reason),v_actor);
 insert into public.jc_audit(actor,action,entity_id) values(v_actor,case when p_proposed_price is null then 'price_draft.discarded' else 'price_draft.proposed' end,p_request);
 return last_revision+1;
end $$;
revoke all on function jc_private.jc_price_draft_history(text,text),jc_private.jc_save_price_draft(uuid,text,text,integer,integer,integer,text) from public,anon,authenticated;
grant execute on function jc_private.jc_price_draft_history(text,text),jc_private.jc_save_price_draft(uuid,text,text,integer,integer,integer,text) to authenticated;
create function public.jc_price_draft_history(p_product text,p_duration text) returns jsonb language sql stable security invoker set search_path='' as $$
 select jc_private.jc_price_draft_history(p_product,p_duration)
$$;
create function public.jc_save_price_draft(p_request uuid,p_product text,p_duration text,p_expected_revision integer,p_expected_price integer,p_proposed_price integer,p_reason text) returns integer language sql security invoker set search_path='' as $$
 select jc_private.jc_save_price_draft(p_request,p_product,p_duration,p_expected_revision,p_expected_price,p_proposed_price,p_reason)
$$;
revoke all on function public.jc_price_draft_history(text,text),public.jc_save_price_draft(uuid,text,text,integer,integer,integer,text) from public,anon,authenticated;
grant execute on function public.jc_price_draft_history(text,text),public.jc_save_price_draft(uuid,text,text,integer,integer,integer,text) to authenticated;
commit;
