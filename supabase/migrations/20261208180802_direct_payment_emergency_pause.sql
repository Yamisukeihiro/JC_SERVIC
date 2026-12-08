create function jc_private.jc_direct_safety_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 return jsonb_build_object('publicEnabled',jc_private.direct_checkout_enabled(),
 'accountsEnabled',(select count(*) from jc_private.direct_accounts where enabled),
 'imagesRetained',(select count(*) from jc_private.direct_proofs where image is not null),
 'imageBytes',(select coalesce(sum(octet_length(image)),0) from jc_private.direct_proofs),
 'imagesRemoved',0);
end $$;
create function jc_private.jc_pause_direct_checkout() returns void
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

revoke all on function jc_private.jc_direct_safety_status(),jc_private.jc_pause_direct_checkout() from public,anon,authenticated;
grant execute on function jc_private.jc_direct_safety_status(),jc_private.jc_pause_direct_checkout() to authenticated;
create function public.jc_direct_safety_status() returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.jc_direct_safety_status()$$;
create function public.jc_pause_direct_checkout() returns void language sql security invoker set search_path='' as $$select jc_private.jc_pause_direct_checkout()$$;
revoke all on function public.jc_direct_safety_status(),public.jc_pause_direct_checkout() from public,anon,authenticated;
grant execute on function public.jc_direct_safety_status(),public.jc_pause_direct_checkout() to authenticated;