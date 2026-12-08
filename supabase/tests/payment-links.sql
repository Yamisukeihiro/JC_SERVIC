set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $$declare c uuid; o uuid; v jsonb; p uuid; secret text; begin
 c:=public.jc_create_customer('Paiement CI','+22670000014');
 o:=public.jc_create_order(c,'[{"product_id":"netflix","duration":"1 mois","quantity":1}]');
 perform public.jc_set_order_status(o,'confirmed');
 begin perform public.jc_issue_payment_link(o,'https://evil.example/invoice',3000);raise exception 'Unsafe URL';exception when raise_exception then if sqlerrm<>'Invalid checkout' then raise;end if;end;
 begin perform public.jc_issue_payment_link(o,'https://app.paydunya.com/sandbox-checkout/invoice/test_CI',1);raise exception 'Wrong amount';exception when raise_exception then if sqlerrm<>'Balance changed' then raise;end if;end;
 v:=public.jc_issue_payment_link(o,'https://app.paydunya.com/sandbox-checkout/invoice/test_CI',3000);
 secret:=v->>'token';
 if public.jc_payment_link_status(secret)->>'amount'<>'3000' then raise exception 'Payment status';end if;
 perform set_config('jc.test.payment_token',secret,true);
 perform set_config('jc.test.payment_order',o::text,true);
end$$;
reset role;
set role anon;
do $$declare secret text:=current_setting('jc.test.payment_token'); p uuid; begin
 if public.jc_payment_link_status(repeat('0',64)) is not null then raise exception 'Unknown token exposed';end if;
 p:=public.jc_submit_payment_proof(secret,'CI-REFERENCE','image/png','iVBORw0KGgo=');
 if public.jc_submit_payment_proof(secret,'CI-REFERENCE','image/png','iVBORw0KGgo=')<>p then raise exception 'Proof replay';end if;
 if public.jc_payment_link_status(secret)->>'proofSubmitted'<>'true' or public.jc_payment_link_status(secret)->'checkoutUrl'<>'null'::jsonb then raise exception 'Proof status';end if;
 begin perform public.jc_submit_payment_proof(secret,'CI-OTHER','image/png','iVBORw0KGgo=');raise exception 'Second proof allowed';exception when raise_exception then if sqlerrm<>'Proof already submitted' then raise;end if;end;
 begin perform public.jc_download_payment_proof(p);raise exception 'Anonymous proof read';exception when insufficient_privilege then null;end;
end$$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare o uuid:=current_setting('jc.test.payment_order')::uuid; p uuid; old text:=current_setting('jc.test.payment_token'); new_token text; begin
 if exists(select 1 from public.jc_payments where order_id=o) then raise exception 'Proof falsely recorded as payment';end if;
 p:=(public.jc_list_payment_proofs(o)->0->>'id')::uuid;
 if public.jc_download_payment_proof(p)->>'mime'<>'image/png' then raise exception 'Owner proof download';end if;
 new_token:=public.jc_issue_payment_link(o,'https://app.paydunya.com/sandbox-checkout/invoice/test_CI2',3000)->>'token';
 if public.jc_payment_link_status(old) is not null then raise exception 'Old link active';end if;
 perform public.jc_record_payment(o,3000,'wave','CI-PROOF-VERIFIED');
 if public.jc_payment_link_status(new_token) is not null then raise exception 'Paid link active';end if;
 perform set_config('jc.test.proof_id',p::text,true);
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 begin perform public.jc_list_payment_proofs(current_setting('jc.test.payment_order')::uuid);raise exception 'Operator proof list';exception when insufficient_privilege then null;end;
 begin perform public.jc_download_payment_proof(current_setting('jc.test.proof_id')::uuid);raise exception 'Operator proof read';exception when insufficient_privilege then null;end;
end$$;
reset role;
