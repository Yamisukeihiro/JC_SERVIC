-- Candidate migration: permanent deletion for expired or disabled promotional campaigns.
-- Owner-only execution with optimistic version check and explicit SUPPRIMER guard.

create or replace function public.jc_delete_promotion_v33(
  p_id uuid,
  p_expected_version integer,
  p_confirm text
)
returns uuid
language plpgsql
security definer
set search_path = public, jc_private, pg_catalog
as $$
declare
  v_promo jc_private.promotions_v33%rowtype;
begin
  if public.jc_my_role() <> 'owner' then
    raise exception 'Owner role required' using errcode = '42501';
  end if;

  if coalesce(p_confirm, '') <> 'SUPPRIMER' then
    raise exception 'Invalid confirmation' using errcode = '22023';
  end if;

  select * into v_promo
  from jc_private.promotions_v33
  where id = p_id
  for update;

  if not found then
    raise exception 'Promotion not found' using errcode = 'P0002';
  end if;

  if v_promo.version <> p_expected_version then
    raise exception 'Promotion changed' using errcode = '40001';
  end if;

  -- Active or scheduled campaigns must be disabled before permanent deletion; expired campaigns may be purged directly.
  if v_promo.enabled and v_promo.ends_at > now() then
    raise exception 'Disable promotion first' using errcode = 'JC001';
  end if;

  delete from jc_private.promotion_targets_v33 where promotion_id = p_id;
  delete from jc_private.promotion_revisions_v33 where promotion_id = p_id;
  delete from jc_private.promotions_v33 where id = p_id;

  return p_id;
end;
$$;

revoke all on function public.jc_delete_promotion_v33(uuid, integer, text) from public;
grant execute on function public.jc_delete_promotion_v33(uuid, integer, text) to authenticated;
