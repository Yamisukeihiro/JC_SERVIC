\set ON_ERROR_STOP on
begin;
insert into jc_private.staff(user_id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','operator');
insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null);
update public.jc_products set availability='available' where id='netflix';
do $$begin
 if jc_private.promotion_price_v33(3333,'percent',15)<>2833 or jc_private.promotion_price_v33(3000,'fixed',500)<>2500 or jc_private.promotion_price_v33(3000,'fixed',3000) is not null or jc_private.promotion_price_v33(1,'percent',99) is not null then raise exception 'Price rules failed';end if;
end$$;
set role anon;
do $$begin
 if public.jc_public_promotions_v33()<>'[]'::jsonb then raise exception 'Unexpected promotion';end if;
 begin perform public.jc_list_promotions_v33();raise exception 'Anonymous list allowed';exception when insufficient_privilege then null;end;
 begin perform * from jc_private.promotions_v33;raise exception 'Anonymous table read allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 begin perform public.jc_save_promotion_v33(gen_random_uuid(),gen_random_uuid(),0,'CI',true,now()-interval '1 day',now()+interval '1 day','percent',20,'[{"productId":"netflix","duration":"1 mois"}]');raise exception 'Operator save allowed';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); t jsonb:='[{"productId":"netflix","duration":"1 mois"}]'; s jsonb; actual integer; expected integer; starts timestamptz:=now()-interval '1 day'; ends timestamptz:=now()+interval '1 day';begin
 select unit_price into strict actual from public.jc_prices where product_id='netflix' and duration='1 mois';
 s:=public.jc_save_promotion_v33(req,a,0,'CI A',true,starts,ends,'percent',20,t);
 if (s->>'version')::int<>1 or public.jc_save_promotion_v33(req,a,0,'CI A',true,starts,ends,'percent',20,t)<>s then raise exception 'Idempotence failure';end if;
 perform public.jc_save_promotion_v33(gen_random_uuid(),b,0,'CI B',true,starts,ends,'percent',30,t);
 expected:=actual-round(actual::numeric*30/100)::int;
 s:=public.jc_public_promotions_v33();
 if jsonb_array_length(s)<>1 or (s->0->>'price')::int<>expected or s->0->>'promotionId'<>b::text then raise exception 'Best promotion failed: %',s;end if;
 begin perform public.jc_save_promotion_v33(gen_random_uuid(),b,0,'Stale',true,starts,ends,'percent',10,t);raise exception 'Stale accepted';exception when raise_exception then if sqlerrm<>'Promotion changed' then raise;end if;end;
 begin perform public.jc_save_promotion_v33(gen_random_uuid(),gen_random_uuid(),0,'Invalid',true,starts,ends,'fixed',actual,t);raise exception 'Zero price accepted';exception when raise_exception then if sqlerrm<>'Unavailable or invalid promotion formula' then raise;end if;end;
 perform public.jc_save_promotion_v33(gen_random_uuid(),b,1,'CI B',false,starts,ends,'percent',30,t);
 if (public.jc_public_promotions_v33()->0->>'promotionId')<>a::text then raise exception 'Disable failed';end if;
 perform public.jc_save_promotion_v33(gen_random_uuid(),a,1,'CI A',true,now()-interval '2 days',now()-interval '1 day','percent',20,t);
 if public.jc_public_promotions_v33()<>'[]'::jsonb or jsonb_array_length(public.jc_promotion_history_v33(a))<>2 then raise exception 'Expiration or revision history failed';end if;
 if (select unit_price from public.jc_prices where product_id='netflix' and duration='1 mois')<>actual then raise exception 'Normal price changed';end if;
end$$;
reset role;
rollback;
