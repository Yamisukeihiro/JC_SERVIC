-- The same staff gate protects both table policies and privileged RPCs.
begin;
create or replace function jc_private.staff_role()
returns text language sql stable security definer set search_path = '' as $$
  select role from jc_private.staff
  where user_id = auth.uid() and enabled and (auth.jwt() ->> 'aal') = 'aal2'
$$;
commit;
