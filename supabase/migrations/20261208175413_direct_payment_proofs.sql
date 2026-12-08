-- Direct transfer proposal, no payment gateway, no anonymous order or receipt writes.
-- Prerequisite: migration 20261208170320_direct_accounts_private_configuration.
-- Public checkout remains disabled even if a reception account is enabled.
create table jc_private.direct_checkout_control (
 singleton boolean primary key default true check(singleton),
 public_enabled boolean not null default false
);
insert into jc_private.direct_checkout_control(singleton) values(true);
alter table jc_private.direct_checkout_control enable row level security;
revoke all on jc_private.direct_checkout_control from public,anon,authenticated;
create function jc_private.direct_checkout_enabled() returns boolean
language sql stable set search_path='' as $$
 select coalesce((select public_enabled from jc_private.direct_checkout_control where singleton),false)
$$;
revoke all on function jc_private.direct_checkout_enabled() from public,anon,authenticated;
create table jc_private.direct_requests (
 id uuid primary key default gen_random_uuid(),
 token_hash bytea not null unique,
 method text not null references jc_private.direct_accounts(method),
 recipient text not null, holder text not null,
 amount integer not null check(amount>0),
 customer_name text not null, customer_phone text not null,
 items jsonb not null,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '48 hours',
 order_id uuid unique references public.jc_orders(id)
);
create index direct_request_phone_date_idx on jc_private.direct_requests(customer_phone,created_at desc);
create index direct_request_date_idx on jc_private.direct_requests(created_at);
create table jc_private.direct_proofs (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null unique references jc_private.direct_requests(id),
 reference text not null check(length(reference) between 3 and 120),
 mime text not null check(mime in ('image/png','image/jpeg')),
 image bytea not null check(octet_length(image) between 8 and 524288),
 created_at timestamptz not null default now()
);
alter table jc_private.direct_accounts enable row level security;
alter table jc_private.direct_requests enable row level security;
alter table jc_private.direct_proofs enable row level security;
revoke all on jc_private.direct_accounts,jc_private.direct_requests,jc_private.direct_proofs from public,anon,authenticated;

create function jc_private.jc_set_direct_account(p_method text,p_recipient text,p_holder text,p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if p_method is null or p_method not in ('wave','orange','moov','mtn') or p_recipient is null or p_recipient !~ '^\+[1-9][0-9]{7,14}$' or p_holder is null or length(trim(p_holder)) not between 2 and 100 or p_holder ~ '[[:cntrl:]]' or p_enabled is null then raise exception 'Invalid account';end if;
 insert into jc_private.direct_accounts(method,recipient,holder,enabled,actor) values(p_method,p_recipient,trim(p_holder),p_enabled,auth.uid())
 on conflict(method) do update set recipient=excluded.recipient,holder=excluded.holder,enabled=excluded.enabled,changed_at=now(),actor=excluded.actor;
end $$;
create function jc_private.jc_direct_accounts() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('method',method,'recipient',recipient,'holder',holder,'enabled',enabled) order by method) from jc_private.direct_accounts),'[]'::jsonb);
end $$;
create function public.jc_direct_methods() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(method order by method),'[]'::jsonb) from jc_private.direct_accounts where enabled and jc_private.direct_checkout_enabled()
$$;
-- Only exact active, available prices can be quoted. No browser prices trusted.
create function jc_private.direct_quote(p_items jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare n int; result jsonb; total bigint;
begin
 if p_items is null or jsonb_typeof(p_items)<>'array' or octet_length(p_items::text)>30000 then raise exception 'Invalid items';end if;
 if jsonb_array_length(p_items) not between 1 and 50 then raise exception 'Invalid item count';end if;
 if exists(select 1 from jsonb_array_elements(p_items) x where jsonb_typeof(x)<>'object' or not (x ?& array['product_id','duration','quantity']) or jsonb_typeof(x->'quantity')<>'number' or (x->>'quantity') !~ '^[1-9][0-9]?$') then raise exception 'Invalid item';end if;
 if (select count(distinct (x->>'product_id',x->>'duration')) from jsonb_array_elements(p_items) x)<>jsonb_array_length(p_items) then raise exception 'Duplicate item';end if;
 perform p.product_id from public.jc_prices p join public.jc_products d on d.id=p.product_id join jsonb_array_elements(p_items) x on x->>'product_id'=p.product_id and x->>'duration'=p.duration order by p.product_id,p.duration for share of p,d;
 select count(*),sum(p.unit_price::bigint*(x->>'quantity')::int),jsonb_agg(jsonb_build_object('product_id',d.id,'product_name',d.name,'duration',p.duration,'quantity',(x->>'quantity')::int,'unit_price',p.unit_price) order by d.id,p.duration)
 into n,total,result from jsonb_array_elements(p_items) x join public.jc_prices p on p.product_id=x->>'product_id' and p.duration=x->>'duration' join public.jc_products d on d.id=p.product_id where p.active and d.active and d.availability='available';
 if n<>jsonb_array_length(p_items) or total is null or total>2147483647 then raise exception 'Unavailable offer';end if;
 return jsonb_build_object('amount',total,'items',result);
end $$;
revoke all on function jc_private.direct_quote(jsonb) from public,anon,authenticated;

create function public.jc_start_direct_payment(p_token text,p_method text,p_name text,p_phone text,p_items jsonb,p_expected_amount integer) returns uuid
language plpgsql security definer set search_path='' as $$
declare account jc_private.direct_accounts%rowtype; quote jsonb; prior jc_private.direct_requests%rowtype; rid uuid;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' or p_name is null or length(trim(p_name)) not between 1 and 100 or p_name ~ '[[:cntrl:]]' or p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' or p_expected_amount is null or p_expected_amount<=0 then raise exception 'Invalid request';end if;
 -- Serialize admission to protect quotas and cleanup. The phone is not verified; external abuse controls are still required.
 perform pg_advisory_xact_lock(hashtextextended('jc-direct-request',0));
 if not jc_private.direct_checkout_enabled() then raise exception 'Checkout disabled';end if;
 select * into account from jc_private.direct_accounts where method=p_method and enabled for share;
 if not found then raise exception 'Method unavailable';end if;
 quote:=jc_private.direct_quote(p_items);
 if (quote->>'amount')::int<>p_expected_amount then raise exception 'Price changed';end if;
 select * into prior from jc_private.direct_requests where token_hash=sha256(convert_to(p_token,'UTF8'));
 if found then
  if prior.method=p_method and prior.customer_name=trim(p_name) and prior.customer_phone=p_phone and prior.items=quote->'items' and prior.amount=p_expected_amount and prior.recipient=account.recipient and prior.holder=account.holder and prior.expires_at>now() then return prior.id;end if;
  raise exception 'Request already used';
 end if;
 -- Purge only stale, unpaid, proof-less requests after the extra proof submission window.
 delete from jc_private.direct_requests r where r.id in (select x.id from jc_private.direct_requests x where x.expires_at+interval '7 days'<=now() and x.order_id is null and not exists(select 1 from jc_private.direct_proofs p where p.request_id=x.id) order by x.created_at limit 200 for update skip locked);
 if (select count(*) from jc_private.direct_requests where customer_phone=p_phone and created_at>now()-interval '24 hours')>=3 then raise exception 'Phone request limit';end if;
 if (select count(*) from jc_private.direct_requests where created_at>now()-interval '24 hours')>=200 then raise exception 'Checkout temporarily unavailable';end if;
 if (select count(*) from jc_private.direct_requests)>=3000 then raise exception 'Checkout temporarily unavailable';end if;
 insert into jc_private.direct_requests(token_hash,method,recipient,holder,amount,customer_name,customer_phone,items) values(sha256(convert_to(p_token,'UTF8')),account.method,account.recipient,account.holder,p_expected_amount,trim(p_name),p_phone,quote->'items') returning id into rid;
 return rid;
end $$;
create function public.jc_payment_link_status(p_token text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jc_private.direct_requests%rowtype; p jc_private.direct_proofs%rowtype; usable boolean;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null;end if;
 select * into r from jc_private.direct_requests where token_hash=sha256(convert_to(p_token,'UTF8'));
 if not found then return null;end if;
 select * into p from jc_private.direct_proofs where request_id=r.id;
 usable:=jc_private.direct_checkout_enabled() and r.expires_at>now() and exists(select 1 from jc_private.direct_accounts a where a.method=r.method and a.enabled and a.recipient=r.recipient and a.holder=r.holder);
 return jsonb_build_object('id',r.id,'amount',r.amount,'currency','XOF','method',r.method,'recipient',case when p.id is null and usable then r.recipient else null end,'holder',case when p.id is null and usable then r.holder else null end,'expiresAt',r.expires_at,'proofSubmitted',p.id is not null,'verified',r.order_id is not null,'canPay',usable and p.id is null);
end $$;
create function public.jc_submit_payment_proof(p_token text,p_reference text,p_mime text,p_base64 text) returns uuid language plpgsql security definer set search_path='' as $$
declare r jc_private.direct_requests%rowtype; content bytea; previous jc_private.direct_proofs%rowtype; pid uuid;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' or p_reference is null or length(trim(p_reference)) not between 3 and 120 or p_reference ~ '[[:cntrl:]]' or p_mime is null or p_mime not in ('image/png','image/jpeg') or p_base64 is null or length(p_base64)>699052 or p_base64 !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception 'Invalid proof';end if;
 select * into r from jc_private.direct_requests where token_hash=sha256(convert_to(p_token,'UTF8')) for update;
 if not found then raise exception 'Request unavailable';end if;
 content:=decode(p_base64,'base64');
 if octet_length(content) not between 8 and 524288 or (p_mime='image/png' and substring(content from 1 for 8)<>decode('89504e470d0a1a0a','hex')) or (p_mime='image/jpeg' and substring(content from 1 for 3)<>decode('ffd8ff','hex')) then raise exception 'Invalid image';end if;
 select * into previous from jc_private.direct_proofs where request_id=r.id;
 if found then
  if previous.reference=trim(p_reference) and previous.mime=p_mime and previous.image=content then return previous.id;end if;
  raise exception 'Proof already submitted';
 end if;
 -- Allow a customer who already transferred to submit after account deactivation,
 -- for seven days after the quote expires; no further transfer instructions shown.
 if r.expires_at+interval '7 days'<=now() then raise exception 'Request unavailable';end if;
 -- Bound retained binary storage and serialize admissions. Existing proofs remain reviewable.
 perform pg_advisory_xact_lock(hashtextextended('jc-direct-proof-capacity',0));
 if (select count(*) from jc_private.direct_proofs)>=250 or (select coalesce(sum(octet_length(image)),0) from jc_private.direct_proofs)+octet_length(content)>100*1024*1024 then raise exception 'Proof storage capacity';end if;
 insert into jc_private.direct_proofs(request_id,reference,mime,image) values(r.id,trim(p_reference),p_mime,content) returning id into pid;
 return pid;
end $$;
create function jc_private.jc_list_direct_requests(p_offset integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if p_offset is null or p_offset<0 then raise exception 'Invalid page';end if;
 return jsonb_build_object('count',(select count(*) from jc_private.direct_proofs),'rows',coalesce((select jsonb_agg(x.value order by x.created_at desc,x.id) from (
 select p.id,p.created_at,jsonb_build_object('id',p.id,'requestId',r.id,'name',r.customer_name,'phone',r.customer_phone,'method',r.method,'recipient',r.recipient,'holder',r.holder,'amount',r.amount,'reference',p.reference,'createdAt',p.created_at,'items',r.items,'orderId',r.order_id) value
 from jc_private.direct_proofs p join jc_private.direct_requests r on r.id=p.request_id order by p.created_at desc,p.id offset p_offset limit 30
 ) x),'[]'::jsonb));
end $$;
create function jc_private.jc_download_payment_proof(p_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 select jsonb_build_object('mime',mime,'base64',encode(image,'base64')) into result from jc_private.direct_proofs where id=p_id;
 if not found then raise exception 'Proof unavailable';end if;
 return result;
end $$;
create function jc_private.jc_accept_direct_payment(p_id uuid,p_verified_reference text) returns uuid language plpgsql security definer set search_path='' as $$
declare r jc_private.direct_requests%rowtype; p jc_private.direct_proofs%rowtype; q jsonb; c uuid; o uuid; existing_count bigint;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 select * into p from jc_private.direct_proofs where id=p_id;
 if not found or p_verified_reference is null or trim(p_verified_reference)<>p.reference then raise exception 'Reference mismatch';end if;
 select * into r from jc_private.direct_requests where id=p.request_id for update;
 if r.order_id is not null then return r.order_id;end if;
 q:=jc_private.direct_quote(r.items);
 if q->'items' is distinct from r.items or (q->>'amount')::int<>r.amount then raise exception 'Quote changed; resolve manually';end if;
 perform pg_advisory_xact_lock(hashtextextended('jc-direct-customer:'||r.customer_phone,0));
 select count(*) into existing_count from public.jc_customers where phone=r.customer_phone;
 if existing_count>1 then raise exception 'Duplicate customer; resolve manually';end if;
 select id into c from public.jc_customers where phone=r.customer_phone and name=r.customer_name;
 if existing_count=1 and c is null then raise exception 'Customer identity mismatch';end if;
 if c is null then c:=jc_private.jc_create_customer(r.customer_name,r.customer_phone);end if;
 o:=jc_private.jc_create_order(c,r.items);
 perform jc_private.jc_set_order_status(o,'confirmed');
 perform jc_private.jc_record_payment(o,r.amount,r.method,p.reference);
 update jc_private.direct_requests set order_id=o where id=r.id;
 return o;
end $$;
revoke all on function jc_private.jc_set_direct_account(text,text,text,boolean),jc_private.jc_direct_accounts(),jc_private.jc_list_direct_requests(integer),jc_private.jc_download_payment_proof(uuid),jc_private.jc_accept_direct_payment(uuid,text) from public,anon,authenticated;
grant execute on function jc_private.jc_set_direct_account(text,text,text,boolean),jc_private.jc_direct_accounts(),jc_private.jc_list_direct_requests(integer),jc_private.jc_download_payment_proof(uuid),jc_private.jc_accept_direct_payment(uuid,text) to authenticated;
create function public.jc_set_direct_account(p_method text,p_recipient text,p_holder text,p_enabled boolean) returns void language sql security invoker set search_path='' as $$select jc_private.jc_set_direct_account(p_method,p_recipient,p_holder,p_enabled)$$;
create function public.jc_direct_accounts() returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.jc_direct_accounts()$$;
create function public.jc_list_direct_requests(p_offset integer) returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.jc_list_direct_requests(p_offset)$$;
create function public.jc_download_payment_proof(p_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.jc_download_payment_proof(p_id)$$;
create function public.jc_accept_direct_payment(p_id uuid,p_verified_reference text) returns uuid language sql security invoker set search_path='' as $$select jc_private.jc_accept_direct_payment(p_id,p_verified_reference)$$;
revoke all on function public.jc_set_direct_account(text,text,text,boolean),public.jc_direct_accounts(),public.jc_list_direct_requests(integer),public.jc_download_payment_proof(uuid),public.jc_accept_direct_payment(uuid,text),public.jc_direct_methods(),public.jc_start_direct_payment(text,text,text,text,jsonb,integer),public.jc_payment_link_status(text),public.jc_submit_payment_proof(text,text,text,text) from public,anon,authenticated;
grant execute on function public.jc_set_direct_account(text,text,text,boolean),public.jc_direct_accounts(),public.jc_list_direct_requests(integer),public.jc_download_payment_proof(uuid),public.jc_accept_direct_payment(uuid,text) to authenticated;
grant execute on function public.jc_direct_methods(),public.jc_start_direct_payment(text,text,text,text,jsonb,integer),public.jc_payment_link_status(text),public.jc_submit_payment_proof(text,text,text,text) to anon,authenticated;
