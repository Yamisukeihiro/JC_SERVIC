-- Keep legacy API compatible but allow initialization only for a currently authorized owner.
create or replace function public.bootstrap_first_owner()
returns boolean language plpgsql security definer set search_path='' as $bootstrap$
declare
 current_uid uuid := auth.uid();
 current_email text := coalesce(auth.jwt()->>'email','');
begin
 if current_uid is null or current_email='' or jc_private.staff_role() is distinct from 'owner' then return false; end if;
 lock table public.authorized_users in exclusive mode;
 if exists(select 1 from public.authorized_users where user_id=current_uid and active) then return true; end if;
 if not exists(select 1 from public.authorized_users) then
  insert into public.authorized_users(user_id,email,role,active) values(current_uid,lower(current_email),'owner',true);
  return true;
 end if;
 return false;
end
$bootstrap$;
revoke execute on function public.bootstrap_first_owner() from public,anon;
grant execute on function public.bootstrap_first_owner() to authenticated;
-- Legacy RLS policies still use this function; authorization is derived from current staff.
create or replace function public.is_authorized_manager()
returns boolean language sql stable security definer set search_path='' as $manager$
 select coalesce(jc_private.staff_role()='owner',false)
 and exists(select 1 from public.authorized_users where user_id=auth.uid() and active);
$manager$;
