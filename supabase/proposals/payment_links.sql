-- Validation proposal only. No automatic payment recording or fulfilment.
create table jc_private.payment_links (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.jc_orders(id),
 token_hash bytea not null unique,
 amount integer not null check(amount>0),
 checkout_url text not null,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '48 hours',
 revoked_at timestamptz
);
create unique index payment_link_one_active on jc_private.payment_links(order_id) where revoked_at is null;
create table jc_private.payment_proofs (
 id uuid primary key default gen_random_uuid(),
 link_id uuid not null unique references jc_private.payment_links(id),
 reference text not null check(length(reference) between 3 and 120),
 mime text not null check(mime in ('image/png','image/jpeg')),
 image bytea not null check(octet_length(image) between 8 and 524288),
 created_at timestamptz not null default now()
);
alter table jc_private.payment_links enable row level security;
alter table jc_private.payment_proofs enable row level security;
revoke all on jc_private.payment_links,jc_private.payment_proofs from public,anon,authenticated;
create function jc_private.valid_checkout_url(p_url text) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(length(p_url)<=512 and (p_url ~ '^https://app[.]paydunya[.]com/(sandbox-checkout|checkout)/invoice/[A-Za-z0-9_-]+$' or p_url ~ '^https://checkout[.]yengapay[.]com/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+$'),false)
$$;
revoke all on function jc_private.valid_checkout_url(text) from public,anon,authenticated;
create function jc_private.jc_issue_payment_link(p_order uuid,p_url text,p_expected_amount integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o public.jc_orders%rowtype; balance bigint; secret text; link_id uuid;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if not jc_private.valid_checkout_url(p_url) or p_expected_amount is null or p_expected_amount<=0 then raise exception 'Invalid checkout';end if;
 select * into o from public.jc_orders where id=p_order for update;
 if not found or o.status<>'confirmed' then raise exception 'Order unavailable';end if;
 select o.total-coalesce(sum(amount),0) into balance from public.jc_payments where order_id=p_order;
 if balance<>p_expected_amount or balance<=0 then raise exception 'Balance changed';end if;
 -- The provider link is separately created and checked by the owner.
 -- Revoke old JC capability; this cannot cancel a provider invoice.
 update jc_private.payment_links set revoked_at=now() where order_id=p_order and revoked_at is null;
 secret:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into jc_private.payment_links(order_id,token_hash,amount,checkout_url,created_by)
 values(p_order,sha256(convert_to(secret,'UTF8')),p_expected_amount,p_url,auth.uid()) returning id into link_id;
 insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'payment.link_created',link_id);
 return jsonb_build_object('token',secret,'id',link_id,'amount',p_expected_amount);
end $$;
create function jc_private.jc_list_payment_proofs(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'reference',p.reference,'mime',p.mime,'createdAt',p.created_at,'amount',l.amount) order by p.created_at desc,p.id) from (select p.* from jc_private.payment_proofs p join jc_private.payment_links l on l.id=p.link_id where l.order_id=p_order order by p.created_at desc,p.id limit 20) p join jc_private.payment_links l on l.id=p.link_id),'[]'::jsonb);
end $$;
create function jc_private.jc_download_payment_proof(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 select jsonb_build_object('mime',mime,'base64',encode(image,'base64')) into result from jc_private.payment_proofs where id=p_id;
 if not found then raise exception 'Proof unavailable';end if;
 return result;
end $$;
revoke all on function jc_private.jc_issue_payment_link(uuid,text,integer),jc_private.jc_list_payment_proofs(uuid),jc_private.jc_download_payment_proof(uuid) from public,anon,authenticated;
grant execute on function jc_private.jc_issue_payment_link(uuid,text,integer),jc_private.jc_list_payment_proofs(uuid),jc_private.jc_download_payment_proof(uuid) to authenticated;
create function public.jc_issue_payment_link(p_order uuid,p_url text,p_expected_amount integer) returns jsonb language sql security invoker set search_path='' as $$select jc_private.jc_issue_payment_link(p_order,p_url,p_expected_amount)$$;
create function public.jc_list_payment_proofs(p_order uuid) returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.jc_list_payment_proofs(p_order)$$;
create function public.jc_download_payment_proof(p_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.jc_download_payment_proof(p_id)$$;
revoke all on function public.jc_issue_payment_link(uuid,text,integer),public.jc_list_payment_proofs(uuid),public.jc_download_payment_proof(uuid) from public,anon,authenticated;
grant execute on function public.jc_issue_payment_link(uuid,text,integer),public.jc_list_payment_proofs(uuid),public.jc_download_payment_proof(uuid) to authenticated;

-- Two narrowly scoped public capability endpoints. Do not grant anon usage
-- of jc_private or access to any table. Tokens are 244 random bits, hashed at rest.
create function public.jc_payment_link_status(p_token text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare l jc_private.payment_links%rowtype; o public.jc_orders%rowtype; balance bigint; has_proof boolean;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null;end if;
 select * into l from jc_private.payment_links where token_hash=sha256(convert_to(p_token,'UTF8')) and revoked_at is null and expires_at>now();
 if not found then return null;end if;
 select * into o from public.jc_orders where id=l.order_id;
 select o.total-coalesce(sum(amount),0) into balance from public.jc_payments where order_id=l.order_id;
 if o.status<>'confirmed' or balance<>l.amount then return null;end if;
 select exists(select 1 from jc_private.payment_proofs where link_id=l.id) into has_proof;
 return jsonb_build_object('amount',l.amount,'currency','XOF','reference',left(l.order_id::text,8),'expiresAt',l.expires_at,'proofSubmitted',has_proof,'checkoutUrl',case when has_proof then null else l.checkout_url end);
end $$;
create function public.jc_submit_payment_proof(p_token text,p_reference text,p_mime text,p_base64 text) returns uuid
language plpgsql security definer set search_path='' as $$
declare l jc_private.payment_links%rowtype; o public.jc_orders%rowtype; balance bigint; content bytea; previous jc_private.payment_proofs%rowtype; proof_id uuid;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' or p_reference is null or length(trim(p_reference)) not between 3 and 120 or p_reference ~ '[[:cntrl:]]' or p_mime is null or p_mime not in ('image/png','image/jpeg') or p_base64 is null or length(p_base64)>699052 or p_base64 !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception 'Invalid proof';end if;
 -- Acquire locks in the same order as issuance (order, then link).
 select * into l from jc_private.payment_links where token_hash=sha256(convert_to(p_token,'UTF8'));
 if not found then raise exception 'Link unavailable';end if;
 select * into o from public.jc_orders where id=l.order_id for update;
 select * into l from jc_private.payment_links where id=l.id and revoked_at is null and expires_at>now() for update;
 if not found or o.status<>'confirmed' then raise exception 'Link unavailable';end if;
 select o.total-coalesce(sum(amount),0) into balance from public.jc_payments where order_id=o.id;
 if balance<>l.amount then raise exception 'Link unavailable';end if;
 content:=decode(p_base64,'base64');
 if octet_length(content) not between 8 and 524288 or (p_mime='image/png' and substring(content from 1 for 8)<>decode('89504e470d0a1a0a','hex')) or (p_mime='image/jpeg' and substring(content from 1 for 3)<>decode('ffd8ff','hex')) then raise exception 'Invalid image';end if;
 select * into previous from jc_private.payment_proofs where link_id=l.id;
 if found then
  if previous.reference=trim(p_reference) and previous.mime=p_mime and previous.image=content then return previous.id;end if;
  raise exception 'Proof already submitted';
 end if;
 insert into jc_private.payment_proofs(link_id,reference,mime,image) values(l.id,trim(p_reference),p_mime,content) returning id into proof_id;
 return proof_id;
end $$;
revoke all on function public.jc_payment_link_status(text),public.jc_submit_payment_proof(text,text,text,text) from public,anon,authenticated;
grant execute on function public.jc_payment_link_status(text),public.jc_submit_payment_proof(text,text,text,text) to anon,authenticated;
