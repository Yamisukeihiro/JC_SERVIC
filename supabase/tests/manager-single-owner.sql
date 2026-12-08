-- Reuse fixture users; test a second owner and an operator with enabled staff entries.
reset role;
update jc_private.manager_access set mode='owner_only',owner_id='00000000-0000-0000-0000-000000000001';
insert into jc_private.staff(user_id,role,enabled) values('00000000-0000-0000-0000-000000000003','owner',true) on conflict(user_id) do update set role='owner',enabled=true;
update jc_private.staff set enabled=true where user_id='00000000-0000-0000-0000-000000000002';
set role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1","is_anonymous":false}',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
 if public.jc_my_role() is distinct from 'owner' then raise exception 'Selected owner denied';end if;
 if (select count(*) from public.jc_products)=0 then raise exception 'Owner catalogue denied';end if;
 begin update jc_private.manager_access set mode='team',owner_id=null;raise exception 'Client can change access mode';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 if public.jc_my_role() is not null or exists(select 1 from public.jc_products) then raise exception 'Operator access leaked';end if;
 begin perform public.jc_create_customer('Denied','+22670000000');raise exception 'Operator write';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$begin
 if public.jc_my_role() is not null or exists(select 1 from public.jc_orders) then raise exception 'Second owner access leaked';end if;
 begin perform public.jc_direct_accounts();raise exception 'Second owner payment config';exception when insufficient_privilege then null;end;
end$$;
reset role;
delete from jc_private.manager_access;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin if public.jc_my_role() is not null then raise exception 'Missing access configuration must deny';end if;end$$;
reset role;
