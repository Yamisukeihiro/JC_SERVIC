-- Reconcile the existing production emergency controls with clean CI databases.
create or replace function jc_private.jc_direct_safety_status()
returns jsonb language plpgsql stable security definer set search_path='' as $status$
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Access denied' using errcode='42501';end if;
 return jsonb_build_object('publicEnabled',jc_private.direct_checkout_enabled(),
 'accountsEnabled',(select count(*) from jc_private.direct_accounts where enabled),
 'imagesRetained',(select count(*) from jc_private.direct_proofs where image is not null),
 'imageBytes',(select coalesce(sum(octet_length(image)),0) from jc_private.direct_proofs),
 'imagesRemoved',0);
end $status$;
create or replace function jc_private.jc_pause_direct_checkout()
returns void language plpgsql security definer set search_path='' as $pause$
declare changed boolean;
begin
 if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Access denied' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('jc-direct-request',0));
 update jc_private.direct_checkout_control set public_enabled=false where singleton and public_enabled returning true into changed;
 if coalesce(changed,false) then insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'payment.checkout_paused',auth.uid());end if;
end $pause$;
create or replace function public.jc_direct_safety_status()
returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.jc_direct_safety_status()$$;
create or replace function public.jc_pause_direct_checkout()
returns void language sql security invoker set search_path='' as $$select jc_private.jc_pause_direct_checkout()$$;
revoke all on function jc_private.jc_direct_safety_status(),jc_private.jc_pause_direct_checkout(),public.jc_direct_safety_status(),public.jc_pause_direct_checkout() from public,anon,authenticated;
grant execute on function jc_private.jc_direct_safety_status(),jc_private.jc_pause_direct_checkout(),public.jc_direct_safety_status(),public.jc_pause_direct_checkout() to authenticated;

-- Owner-only reactivation, preserving emergency pause and request admission lock.
create function jc_private.jc_resume_direct_checkout(p_confirmed boolean)
returns void language plpgsql security definer set search_path='' as $resume$
declare actor uuid:=auth.uid();
begin
 if actor is null or jc_private.staff_role() is distinct from 'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if p_confirmed is distinct from true then raise exception 'Explicit confirmation required';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('jc-direct-request',0));
 if not exists(select 1 from jc_private.direct_accounts where enabled and recipient ~ '^[+][1-9][0-9]{7,14}$' and length(trim(holder)) between 2 and 100)
 or exists(select 1 from jc_private.direct_accounts where enabled and (recipient !~ '^[+][1-9][0-9]{7,14}$' or length(trim(holder)) not between 2 and 100)) then raise exception 'Invalid reception accounts';end if;
 if not exists(select 1 from public.jc_products d join public.jc_prices p on p.product_id=d.id where d.active and d.availability='available' and p.active) then raise exception 'No available offer';end if;
 if (select count(*) from jc_private.direct_proofs)>=250 or (select coalesce(sum(octet_length(image)),0) from jc_private.direct_proofs)>=100*1024*1024 then raise exception 'Proof storage capacity';end if;
 update jc_private.direct_checkout_control set public_enabled=true where singleton and not public_enabled;
 if found then insert into public.jc_audit(actor,action,entity_id) values(actor,'payment.checkout_reenabled',actor);end if;
end $resume$;
revoke all on function jc_private.jc_resume_direct_checkout(boolean) from public,anon,authenticated;
grant execute on function jc_private.jc_resume_direct_checkout(boolean) to authenticated;
create function public.jc_resume_direct_checkout(p_confirmed boolean)
returns void language sql security invoker set search_path='' as $$select jc_private.jc_resume_direct_checkout(p_confirmed)$$;
revoke all on function public.jc_resume_direct_checkout(boolean) from public,anon,authenticated;
grant execute on function public.jc_resume_direct_checkout(boolean) to authenticated;
