-- Keep the historical key and all private price rows for Manager and existing orders.
update public.jc_products set name='Google One'
 where id='google-one-400' and name='Google One 400 Go';

CREATE OR REPLACE FUNCTION public.jc_historical_catalogue_v3()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(
   case when x->>'id'='google-one-400' and jc_private.staff_role() is null
    then jsonb_build_object('id',x->>'id','name','Google One','category',x->>'category',
      'active',x->'active','availability',x->>'availability','channel','whatsapp','prices','[]'::jsonb)
    else x end order by x->>'id'
 ),'[]'::jsonb)
 from jsonb_array_elements(jc_private.historical_catalogue_v3()) as items(x)
$function$;

CREATE OR REPLACE FUNCTION public.jc_public_promotions_v33()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(jsonb_build_object('productId',q.product_id,'duration',q.duration,'regularPrice',q.unit_price,'price',v.price,'promotionId',v.promotion_id,'promotionName',v.promotion_name,'endsAt',v.ends_at) order by q.product_id,q.duration),'[]'::jsonb)
 from public.jc_prices q join public.jc_products d on d.id=q.product_id
 cross join lateral jc_private.effective_promotion_v33(q.product_id,q.duration,q.unit_price,now()) v
 where q.active and d.active and d.availability='available' and q.product_id<>'google-one-400'
$function$;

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
 -- Validate cart structure even on replay; ignore browser-supplied price and campaign fields.
 if p_items is null or jsonb_typeof(p_items)<>'array' or octet_length(p_items::text)>30000 then raise exception 'Invalid items';end if;
 if jsonb_array_length(p_items) not between 1 and 50 then raise exception 'Invalid item count';end if;
 if exists(select 1 from jsonb_array_elements(p_items) x where jsonb_typeof(x)<>'object' or not (x ?& array['product_id','duration','quantity']) or jsonb_typeof(x->'quantity')<>'number' or (x->>'quantity') !~ '^[1-9][0-9]?$') then raise exception 'Invalid item';end if;
 if (select count(distinct (x->>'product_id',x->>'duration')) from jsonb_array_elements(p_items) x)<>jsonb_array_length(p_items) then raise exception 'Duplicate item';end if;
 select * into prior from jc_private.direct_requests where token_hash=sha256(convert_to(p_token,'UTF8'));
 if found then
  if prior.method=p_method and prior.customer_name=trim(p_name) and prior.customer_phone=p_phone and prior.amount=p_expected_amount and prior.recipient=account.recipient and prior.holder=account.holder and prior.expires_at>now()
   and (select jsonb_agg(jsonb_build_array(x->>'product_id',x->>'duration',(x->>'quantity')::int) order by x->>'product_id',x->>'duration') from jsonb_array_elements(prior.items) x)
    =(select jsonb_agg(jsonb_build_array(x->>'product_id',x->>'duration',(x->>'quantity')::int) order by x->>'product_id',x->>'duration') from jsonb_array_elements(p_items) x)
  then return prior.id;end if;
  raise exception 'Request already used';
 end if;
 -- Previously admitted requests can be resumed, but the public checkout cannot create new ones.
 if exists(select 1 from jsonb_array_elements(p_items) x where x->>'product_id'='google-one-400')
 then raise exception 'WhatsApp only';end if;
 quote:=jc_private.direct_quote(p_items);
 if (quote->>'amount')::int<>p_expected_amount then raise exception 'Price changed';end if;
 -- Purge only stale, unpaid, proof-less requests after the extra proof submission window.
 delete from jc_private.direct_requests r where r.id in (select x.id from jc_private.direct_requests x where x.expires_at+interval '7 days'<=now() and x.order_id is null and not exists(select 1 from jc_private.direct_proofs p where p.request_id=x.id) order by x.created_at limit 200 for update skip locked);
 if (select count(*) from jc_private.direct_requests where customer_phone=p_phone and created_at>now()-interval '24 hours')>=10 then raise exception 'Phone request limit';end if;
 if (select count(*) from jc_private.direct_requests where created_at>now()-interval '24 hours')>=200 then raise exception 'Checkout temporarily unavailable';end if;
 if (select count(*) from jc_private.direct_requests)>=3000 then raise exception 'Checkout temporarily unavailable';end if;
 insert into jc_private.direct_requests(token_hash,method,recipient,holder,amount,customer_name,customer_phone,items) values(sha256(convert_to(p_token,'UTF8')),account.method,account.recipient,account.holder,p_expected_amount,trim(p_name),p_phone,quote->'items') returning id into rid;
 return rid;
end $function$;
