\set ON_ERROR_STOP on
begin;
-- The V1 table is present in production; provide a minimal compatibility fixture
-- if it is absent from this disposable V2 database.
create table if not exists public.authorized_users(
 user_id uuid primary key references auth.users(id),
 email text not null,
 role text not null,
 active boolean not null default true
);
delete from public.authorized_users;
insert into jc_private.staff(user_id,role) values
 ('00000000-0000-0000-0000-000000000001','owner'),
 ('00000000-0000-0000-0000-000000000002','operator')
 on conflict(user_id) do nothing;
insert into jc_private.manager_access(singleton,mode,owner_id)
 values(true,'owner_only','00000000-0000-0000-0000-000000000001')
 on conflict(singleton) do update set mode=excluded.mode,owner_id=excluded.owner_id;
grant execute on function public.bootstrap_first_owner() to anon,authenticated;
set local role authenticated;
select set_config('request.jwt.claims','{"email":"other@example.invalid","aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 if public.bootstrap_first_owner() is distinct from false then raise exception 'Non-owner bootstrap was allowed'; end if;
end$$;
select set_config('request.jwt.claims','{"email":"owner@example.invalid","aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
 if public.bootstrap_first_owner() is distinct from true then raise exception 'Configured owner denied'; end if;
 if public.bootstrap_first_owner() is distinct from true then raise exception 'Owner retry denied'; end if;
end$$;
reset role;
do $$begin
 if (select count(*) from public.authorized_users)<>1 or not exists(select 1 from public.authorized_users where user_id='00000000-0000-0000-0000-000000000001' and role='owner' and active) then raise exception 'Unexpected legacy owner';end if;
end$$;
rollback;
