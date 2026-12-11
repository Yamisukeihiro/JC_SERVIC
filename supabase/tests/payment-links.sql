-- Local fixture: artificial recipient and stock only, rolled back.
update public.jc_products set availability='available' where id='netflix';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select public.jc_set_direct_account('orange','+22670000014','Compte CI fictif',true);
reset role;
set role anon;
do $$begin
 if public.jc_direct_methods()<>'[]'::jsonb then raise exception 'Closed gate lists methods';end if;
 begin perform public.jc_start_direct_payment(repeat('c',64),'orange','Closed CI','+22670000015','[{"product_id":"netflix","duration":"1 mois","quantity":1}]',3000);raise exception 'Closed gate accepted';exception when raise_exception then if sqlerrm<>'Checkout disabled' then raise;end if;end;
end$$;
reset role;
update jc_private.direct_checkout_control set public_enabled=true;
set role anon;
do $$declare t text:=repeat('a',64); r uuid; p uuid; items jsonb:='[{"product_id":"netflix","duration":"1 mois","quantity":1}]';begin
 if public.jc_direct_methods()<>'["orange"]'::jsonb then raise exception 'Method list';end if;
 begin perform public.jc_start_direct_payment(t,'orange','Client direct CI','+22670000015',items,1);raise exception 'Wrong amount accepted';exception when raise_exception then if sqlerrm<>'Price changed' then raise;end if;end;
 r:=public.jc_start_direct_payment(t,'orange','Client direct CI','+22670000015',items,3000);
 if public.jc_start_direct_payment(t,'orange','Client direct CI','+22670000015',items,3000)<>r then raise exception 'Replay';end if;
 if public.jc_payment_link_status(t)->>'recipient'<>'+22670000014' or public.jc_payment_link_status(t)->>'amount'<>'3000' then raise exception 'Instructions';end if;
 if public.jc_payment_link_status(repeat('b',64)) is not null then raise exception 'Unknown token';end if;
 perform public.jc_start_direct_payment(repeat('b',64),'orange','Client direct CI','+22670000015',items,3000);
 perform public.jc_start_direct_payment(repeat('c',64),'orange','Client direct CI','+22670000015',items,3000);
 -- Three requests already exist; create seven more, then prove the 11th is refused.
 for i in 4..10 loop
  perform public.jc_start_direct_payment(md5('quota-'||i)||md5('quota-extra-'||i),'orange','Client direct CI','+22670000015',items,3000);
 end loop;
 if public.jc_start_direct_payment(t,'orange','Client direct CI','+22670000015',items,3000)<>r then raise exception 'Replay at quota';end if;
 begin perform public.jc_start_direct_payment(repeat('d',64),'orange','Client direct CI','+22670000015',items,3000);raise exception 'Phone quota bypassed';exception when raise_exception then if sqlerrm<>'Phone request limit' then raise;end if;end;
 p:=public.jc_submit_payment_proof(t,'CI-DIRECT','image/png','iVBORw0KGgo=');
 if public.jc_submit_payment_proof(t,'CI-DIRECT','image/png','iVBORw0KGgo=')<>p then raise exception 'Proof replay';end if;
 if public.jc_payment_link_status(t)->>'proofSubmitted'<>'true' or public.jc_payment_link_status(t)->'recipient'<>'null'::jsonb then raise exception 'Proof state';end if;
 begin perform public.jc_download_payment_proof(p);raise exception 'Anonymous proof read';exception when insufficient_privilege then null;end;
 perform set_config('jc.test.direct_proof',p::text,true);
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 begin perform public.jc_accept_direct_payment(current_setting('jc.test.direct_proof')::uuid,'CI-DIRECT');raise exception 'Operator verification';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare p uuid:=current_setting('jc.test.direct_proof')::uuid; o uuid;begin
 if exists(select 1 from public.jc_payments where reference='CI-DIRECT') then raise exception 'Proof created payment';end if;
 if public.jc_download_payment_proof(p)->>'mime'<>'image/png' then raise exception 'Download';end if;
 begin perform public.jc_accept_direct_payment(p,'wrong');raise exception 'Wrong reference accepted';exception when raise_exception then if sqlerrm<>'Reference mismatch' then raise;end if;end;
 o:=public.jc_accept_direct_payment(p,'CI-DIRECT');
 if public.jc_accept_direct_payment(p,'CI-DIRECT')<>o or (select count(*) from public.jc_payments where order_id=o)<>1 or (select total from public.jc_orders where id=o)<>3000 then raise exception 'Verified import';end if;
 if public.jc_payment_link_status(repeat('a',64))->>'verified'<>'true' then raise exception 'Verified state';end if;
end$$;
reset role;
