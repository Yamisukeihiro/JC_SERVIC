CREATE OR REPLACE FUNCTION public.jc_start_direct_payment(p_token text, p_method text, p_name text, p_phone text, p_items jsonb, p_expected_amount integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 if (select count(*) from jc_private.direct_requests where customer_phone=p_phone and created_at>now()-interval '24 hours')>=10 then raise exception 'Phone request limit';end if;
 if (select count(*) from jc_private.direct_requests where created_at>now()-interval '24 hours')>=200 then raise exception 'Checkout temporarily unavailable';end if;
 if (select count(*) from jc_private.direct_requests)>=3000 then raise exception 'Checkout temporarily unavailable';end if;
 insert into jc_private.direct_requests(token_hash,method,recipient,holder,amount,customer_name,customer_phone,items) values(sha256(convert_to(p_token,'UTF8')),account.method,account.recipient,account.holder,p_expected_amount,trim(p_name),p_phone,quote->'items') returning id into rid;
 return rid;
end $function$;

-- Atomic owner-only creation of a complete product card.
create function public.jc_create_complete_offer_v3(p_request uuid,p_name text,p_category text,p_formulas jsonb,p_description text,p_mime text,p_logo text,p_publish boolean,p_confirmed boolean)
returns text language plpgsql security invoker set search_path='' as $complete$
declare v_id text;
begin
 v_id:=jc_private.create_manager_offer_v2(p_request,p_name,p_category,p_formulas);
 perform jc_private.save_manager_offer_content_v2(v_id,p_description,p_mime,p_logo,p_publish,p_confirmed);
 return v_id;
end $complete$;
revoke all on function public.jc_create_complete_offer_v3(uuid,text,text,jsonb,text,text,text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.jc_create_complete_offer_v3(uuid,text,text,jsonb,text,text,text,boolean,boolean) to authenticated;
