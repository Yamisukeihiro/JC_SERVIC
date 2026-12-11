-- Run only inside a transaction to be rolled back, or against a disposable DB.
do $test$
declare uid uuid; mail text;
begin
 if has_function_privilege('anon','public.bootstrap_first_owner()','EXECUTE') then raise exception 'Anonymous bootstrap callable'; end if;
 select a.owner_id,u.email into strict uid,mail from jc_private.manager_access a join auth.users u on u.id=a.owner_id join jc_private.staff s on s.user_id=a.owner_id where a.mode='owner_only' and s.role='owner' and s.enabled;
 perform set_config('jc.recipe.owner',uid::text,true);
 perform set_config('jc.recipe.email',mail,true);
end
$test$;
set local role authenticated;
do $test$
declare fake uuid := gen_random_uuid();
begin
 perform set_config('request.jwt.claim.sub',fake::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',fake,'email','test@example.invalid','aal','aal1','is_anonymous',false)::text,true);
 if public.bootstrap_first_owner() is distinct from false then raise exception 'Unapproved bootstrap'; end if;
 if public.is_authorized_manager() is distinct from false then raise exception 'Unapproved legacy access'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('jc.recipe.owner'),true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('jc.recipe.owner'),'email',current_setting('jc.recipe.email'),'aal','aal1','is_anonymous',false)::text,true);
 if jc_private.staff_role() is distinct from 'owner' then raise exception 'Configured owner role fixture not recognized'; end if;
 if public.bootstrap_first_owner() is distinct from true then raise exception 'Configured owner bootstrap failed'; end if;
 if public.is_authorized_manager() is distinct from true then raise exception 'Configured owner legacy authorization failed'; end if;
 if public.jc_direct_methods() is null then raise exception 'Checkout read regression'; end if;
end
$test$;
reset role;
