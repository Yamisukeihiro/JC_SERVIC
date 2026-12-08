-- Proposal only: no data removal automatically. 90 days is a provisional minimum,
-- not a legal retention determination. Keep public checkout closed until release review.
alter table jc_private.direct_proofs alter column image drop not null;
alter table jc_private.direct_proofs add column image_digest bytea;
update jc_private.direct_proofs set image_digest=sha256(image);
alter table jc_private.direct_proofs alter column image_digest set not null;
alter table jc_private.direct_proofs add constraint direct_proof_digest_length check(octet_length(image_digest)=32);
alter table jc_private.direct_proofs add column removed_at timestamptz, add column removed_by uuid references auth.users(id), add column removal_reason text;
alter table jc_private.direct_proofs add constraint direct_proof_removal_consistent check(
 (image is not null and removed_at is null and removed_by is null and removal_reason is null)
 or (image is null and removed_at is not null and removed_by is not null and removal_reason is not null)
);
create or replace function jc_private.jc_direct_safety_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 return jsonb_build_object('publicEnabled',jc_private.direct_checkout_enabled(),
 'accountsEnabled',(select count(*) from jc_private.direct_accounts where enabled),
 'imagesRetained',(select count(*) from jc_private.direct_proofs where image is not null),
 'imageBytes',(select coalesce(sum(octet_length(image)),0) from jc_private.direct_proofs),
 'imagesRemoved',(select count(*) from jc_private.direct_proofs where removed_at is not null));
end $$;
create or replace function jc_private.jc_pause_direct_checkout() returns void
language plpgsql security definer set search_path='' as $$
declare changed boolean;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 -- Same admission lock as start_direct_payment; no browser reactivation path.
 perform pg_advisory_xact_lock(hashtextextended('jc-direct-request',0));
 update jc_private.direct_checkout_control set public_enabled=false where singleton and public_enabled returning true into changed;
 if coalesce(changed,false) then
 insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'payment.checkout_paused',auth.uid());
 end if;
end $$;
create function jc_private.jc_remove_verified_proof_image(p_id uuid,p_reference text,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare p jc_private.direct_proofs%rowtype; r jc_private.direct_requests%rowtype; o public.jc_orders%rowtype; verified_at timestamptz;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if p_reason is null or length(trim(p_reason)) not between 10 and 300 or p_reason ~ '[[:cntrl:]]' then raise exception 'Invalid removal reason';end if;
 select * into p from jc_private.direct_proofs where id=p_id;
 if not found then raise exception 'Proof unavailable';end if;
 select * into r from jc_private.direct_requests where id=p.request_id for update;
 select * into p from jc_private.direct_proofs where id=p_id for update;
 if p_reference is null or trim(p_reference)<>p.reference then raise exception 'Reference mismatch';end if;
 if r.order_id is null then raise exception 'Unverified proof';end if;
 select * into o from public.jc_orders where id=r.order_id for update;
 select max(v.verified_at) into verified_at from public.jc_payments v where v.order_id=o.id and v.method=r.method and v.reference=p.reference and v.amount=r.amount;
 if not found or o.status is distinct from 'fulfilled' or verified_at is null then raise exception 'Order not fulfilled';end if;
 if greatest(p.created_at,verified_at)>now()-interval '90 days' then raise exception 'Retention minimum not reached';end if;
 if p.removed_at is not null then return;end if;
 update jc_private.direct_proofs set image=null,removed_at=now(),removed_by=auth.uid(),removal_reason=trim(p_reason) where id=p_id;
 insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'payment.proof_image_removed',p_id);
end $$;
revoke all on function jc_private.jc_direct_safety_status(),jc_private.jc_pause_direct_checkout(),jc_private.jc_remove_verified_proof_image(uuid,text,text) from public,anon,authenticated;
grant execute on function jc_private.jc_direct_safety_status(),jc_private.jc_pause_direct_checkout(),jc_private.jc_remove_verified_proof_image(uuid,text,text) to authenticated;
create or replace function public.jc_direct_safety_status() returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.jc_direct_safety_status()$$;
create or replace function public.jc_pause_direct_checkout() returns void language sql security invoker set search_path='' as $$select jc_private.jc_pause_direct_checkout()$$;
create function public.jc_remove_verified_proof_image(p_id uuid,p_reference text,p_reason text) returns void language sql security invoker set search_path='' as $$select jc_private.jc_remove_verified_proof_image(p_id,p_reference,p_reason)$$;
revoke all on function public.jc_direct_safety_status(),public.jc_pause_direct_checkout(),public.jc_remove_verified_proof_image(uuid,text,text) from public,anon,authenticated;
grant execute on function public.jc_direct_safety_status(),public.jc_pause_direct_checkout(),public.jc_remove_verified_proof_image(uuid,text,text) to authenticated;

create or replace function public.jc_submit_payment_proof(p_token text,p_reference text,p_mime text,p_base64 text) returns uuid language plpgsql security definer set search_path='' as $$
declare r jc_private.direct_requests%rowtype; content bytea; previous jc_private.direct_proofs%rowtype; pid uuid;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' or p_reference is null or length(trim(p_reference)) not between 3 and 120 or p_reference ~ '[[:cntrl:]]' or p_mime is null or p_mime not in ('image/png','image/jpeg') or p_base64 is null or length(p_base64)>699052 or p_base64 !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception 'Invalid proof';end if;
 select * into r from jc_private.direct_requests where token_hash=sha256(convert_to(p_token,'UTF8')) for update;
 if not found then raise exception 'Request unavailable';end if;
 content:=decode(p_base64,'base64');
 if octet_length(content) not between 8 and 524288 or (p_mime='image/png' and substring(content from 1 for 8)<>decode('89504e470d0a1a0a','hex')) or (p_mime='image/jpeg' and substring(content from 1 for 3)<>decode('ffd8ff','hex')) then raise exception 'Invalid image';end if;
 select * into previous from jc_private.direct_proofs where request_id=r.id;
 if found then
  if previous.reference=trim(p_reference) and previous.mime=p_mime and previous.image_digest=sha256(content) then return previous.id;end if;
  raise exception 'Proof already submitted';
 end if;
 -- Allow a customer who already transferred to submit after account deactivation,
 -- for seven days after the quote expires; no further transfer instructions shown.
 if r.expires_at+interval '7 days'<=now() then raise exception 'Request unavailable';end if;
 -- Bound retained binary storage and serialize admissions. Existing proofs remain reviewable.
 perform pg_advisory_xact_lock(hashtextextended('jc-direct-proof-capacity',0));
 if (select count(*) from jc_private.direct_proofs where image is not null)>=250 or (select coalesce(sum(octet_length(image)),0) from jc_private.direct_proofs)+octet_length(content)>100*1024*1024 then raise exception 'Proof storage capacity';end if;
 insert into jc_private.direct_proofs(request_id,reference,mime,image,image_digest) values(r.id,trim(p_reference),p_mime,content,sha256(content)) returning id into pid;
 return pid;
end $$;
create or replace function jc_private.jc_list_direct_requests(p_offset integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if p_offset is null or p_offset<0 then raise exception 'Invalid page';end if;
 return jsonb_build_object('count',(select count(*) from jc_private.direct_proofs),'rows',coalesce((select jsonb_agg(x.value order by x.created_at desc,x.id) from (
 select p.id,p.created_at,jsonb_build_object('id',p.id,'requestId',r.id,'name',r.customer_name,'phone',r.customer_phone,'method',r.method,'recipient',r.recipient,'holder',r.holder,'amount',r.amount,'reference',p.reference,'createdAt',p.created_at,'items',r.items,'orderId',r.order_id,'imageAvailable',p.image is not null,'removedAt',p.removed_at) value
 from jc_private.direct_proofs p join jc_private.direct_requests r on r.id=p.request_id order by p.created_at desc,p.id offset p_offset limit 30
 ) x),'[]'::jsonb));
end $$;
create or replace function jc_private.jc_download_payment_proof(p_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 select jsonb_build_object('mime',mime,'base64',encode(image,'base64')) into result from jc_private.direct_proofs where id=p_id and image is not null;
 if not found then raise exception 'Proof unavailable';end if;
 return result;
end $$;
