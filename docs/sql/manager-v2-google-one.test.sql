\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
insert into jc_private.direct_accounts(method,recipient,holder,enabled,actor) values('orange','+99900000001','Recette promotion',true,'00000000-0000-0000-0000-000000000001') on conflict(method) do update set enabled=true;
update public.jc_products set availability='available' where id='netflix';
update jc_private.direct_checkout_control set public_enabled=true where singleton;
set local role anon;
do $$
declare entry jsonb;
begin
 select x into strict entry from jsonb_array_elements(public.jc_historical_catalogue_v3()) x
  where x->>'id'='google-one-400';
 if entry->>'channel' is distinct from 'whatsapp' or entry->>'name' is distinct from 'Google One'
  or entry ?| array['basePrice','baseDuration','formulas','description'] or entry->'prices' is distinct from '[]'::jsonb
 then raise exception 'Public offer leaked a price or plan';end if;
 if exists(select from jsonb_array_elements(public.jc_public_promotions_v33()) x where x->>'productId'='google-one-400')
 then raise exception 'Public promotion leaked';end if;
 begin
  perform public.jc_start_direct_payment(repeat('c',64),'orange','CI Google One','+99900000003',
   '[{"product_id":"google-one-400","duration":"1 mois","quantity":1}]'::jsonb,4000);
  raise exception 'Direct payment allowed';
 exception when raise_exception then
  if sqlerrm<>'WhatsApp only' then raise;end if;
 end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$
declare entry jsonb;
begin
 select x into strict entry from jsonb_array_elements(public.jc_historical_catalogue_v3()) x
  where x->>'id'='google-one-400';
 if jsonb_array_length(entry->'formulas') is distinct from 3 or entry->>'basePrice' is distinct from '4000'
 then raise exception 'Private tariff missing';end if;
end $$;
rollback;
