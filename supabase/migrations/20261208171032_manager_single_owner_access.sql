-- Manager access is fail-closed. Only a database administrator can change the mode.
create table jc_private.manager_access (
 singleton boolean primary key default true check(singleton),
 mode text not null default 'owner_only' check(mode in ('owner_only','team')),
 owner_id uuid references auth.users(id) on delete cascade,
 check((mode='owner_only' and owner_id is not null) or (mode='team' and owner_id is null))
);
alter table jc_private.manager_access enable row level security;
revoke all on jc_private.manager_access from public,anon,authenticated;
-- Bootstrap only an unambiguous existing owner. Empty/new databases deny access.
insert into jc_private.manager_access(singleton,mode,owner_id)
select true,'owner_only',s.user_id from jc_private.staff s
where s.enabled and s.role='owner' and (select count(*) from jc_private.staff where enabled and role='owner')=1;
create or replace function jc_private.staff_role() returns text
language sql stable security definer set search_path='' as $$
 select s.role from jc_private.staff s
 join jc_private.manager_access a on a.singleton
 where s.user_id=auth.uid() and s.enabled
 and auth.jwt()->>'aal' in ('aal1','aal2')
 and coalesce(auth.jwt()->>'is_anonymous','false')='false'
 and (a.mode='team' or (a.mode='owner_only' and s.role='owner' and s.user_id=a.owner_id))
$$;
revoke all on function jc_private.staff_role() from public,anon,authenticated;
grant execute on function jc_private.staff_role() to authenticated;
