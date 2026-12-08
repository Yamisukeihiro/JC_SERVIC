-- Manager: password-only sessions authorized by the existing private staff registry.
-- Explicit owner request; no signup, public data access or role elevation.
begin;
create or replace function jc_private.staff_role() returns text
language sql stable security definer set search_path='' as $$
 select s.role from jc_private.staff s
 where s.user_id=auth.uid() and s.enabled
 and auth.jwt()->>'aal' in ('aal1','aal2')
 and coalesce(auth.jwt()->>'is_anonymous','false')='false'
$$;
revoke all on function jc_private.staff_role() from public,anon,authenticated;
grant execute on function jc_private.staff_role() to authenticated;
commit;
