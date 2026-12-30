-- Serialize with promotion edits and order quotes. Preserve completed orders and their prices.
create function jc_private.delete_promotion_v33(p_id uuid, p_expected_version integer, p_confirm text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  promo jc_private.promotions_v33%rowtype;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_confirm is distinct from 'SUPPRIMER' then
    raise exception 'Invalid confirmation' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('jc-direct-request',0));
  select * into strict promo from jc_private.promotions_v33 where id=p_id for update;
  if promo.version is distinct from p_expected_version then
    raise exception 'Promotion changed' using errcode='40001';
  end if;
  if promo.enabled and promo.ends_at>now() then
    raise exception 'Disable promotion first' using errcode='JC001';
  end if;
  delete from jc_private.promotion_targets_v33 where promotion_id=p_id;
  delete from jc_private.promotion_revisions_v33 where promotion_id=p_id;
  delete from jc_private.promotions_v33 where id=p_id;
  insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'promotion.deleted',p_id);
  return p_id;
end $$;

create function public.jc_delete_promotion_v33(p_id uuid, p_expected_version integer, p_confirm text)
returns uuid language sql security invoker set search_path='' as $$
  select jc_private.delete_promotion_v33(p_id,p_expected_version,p_confirm)
$$;
revoke all on function jc_private.delete_promotion_v33(uuid,integer,text),
  public.jc_delete_promotion_v33(uuid,integer,text) from public, anon, authenticated;
grant execute on function jc_private.delete_promotion_v33(uuid,integer,text),
  public.jc_delete_promotion_v33(uuid,integer,text) to authenticated;
