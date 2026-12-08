-- Runs after payment-links.sql, in the same disposable rolled-back fixture.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 begin perform public.jc_pause_direct_checkout();raise exception 'Operator can pause';exception when insufficient_privilege then null;end;
 begin perform public.jc_remove_verified_proof_image(current_setting('jc.test.direct_proof')::uuid,'CI-DIRECT','Test retention CI');raise exception 'Operator can remove';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare p uuid:=current_setting('jc.test.direct_proof')::uuid; o uuid;begin
 if public.jc_direct_safety_status()->>'publicEnabled'<>'true' then raise exception 'Expected open fixture';end if;
 perform public.jc_pause_direct_checkout();
 if public.jc_direct_methods()<>'[]'::jsonb then raise exception 'Pause failed';end if;
 perform public.jc_pause_direct_checkout();
 if (select count(*) from public.jc_audit where action='payment.checkout_paused')<>1 then raise exception 'Pause audit replay';end if;
 o:=public.jc_accept_direct_payment(p,'CI-DIRECT');
 begin perform public.jc_remove_verified_proof_image(p,'CI-DIRECT','Test retention CI');raise exception 'Unfulfilled removal';exception when raise_exception then if sqlerrm<>'Order not fulfilled' then raise;end if;end;
end$$;
reset role;
-- Administrative fixture aging and fulfilled order. No real data.
update public.jc_orders set status='fulfilled' where id=(select r.order_id from jc_private.direct_requests r join jc_private.direct_proofs p on p.request_id=r.id where p.id=current_setting('jc.test.direct_proof')::uuid);
set role authenticated;
do $$begin
 begin perform public.jc_remove_verified_proof_image(current_setting('jc.test.direct_proof')::uuid,'CI-DIRECT','Test retention CI');raise exception 'Premature removal';exception when raise_exception then if sqlerrm<>'Retention minimum not reached' then raise;end if;end;
end$$;
reset role;
update jc_private.direct_proofs set created_at=now()-interval '91 days' where id=current_setting('jc.test.direct_proof')::uuid;
update public.jc_payments set verified_at=now()-interval '91 days' where order_id=(select r.order_id from jc_private.direct_requests r join jc_private.direct_proofs p on p.request_id=r.id where p.id=current_setting('jc.test.direct_proof')::uuid);
set role authenticated;
do $$declare p uuid:=current_setting('jc.test.direct_proof')::uuid;begin
 perform public.jc_remove_verified_proof_image(p,'CI-DIRECT','Test retention CI');
 perform public.jc_remove_verified_proof_image(p,'CI-DIRECT','Test retention CI');
 if public.jc_direct_safety_status()->>'imagesRemoved'<>'1' or public.jc_direct_safety_status()->>'imagesRetained'<>'0' then raise exception 'Removal accounting';end if;
 if public.jc_payment_link_status(repeat('a',64))->>'verified'<>'true' then raise exception 'Verified status lost';end if;
 if (select count(*) from public.jc_audit where action='payment.proof_image_removed' and entity_id=p)<>1 then raise exception 'Removal audit';end if;
 begin perform public.jc_download_payment_proof(p);raise exception 'Removed image still downloadable';exception when raise_exception then if sqlerrm<>'Proof unavailable' then raise;end if;end;
end$$;
reset role;
set role anon;
do $$begin
 if public.jc_submit_payment_proof(repeat('a',64),'CI-DIRECT','image/png','iVBORw0KGgo=') is null then raise exception 'Original proof replay failed';end if;
 begin perform public.jc_pause_direct_checkout();raise exception 'Anon pause';exception when insufficient_privilege then null;end;
end$$;
reset role;
