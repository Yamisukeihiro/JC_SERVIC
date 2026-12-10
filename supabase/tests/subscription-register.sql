set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare i uuid:='00000000-0000-4000-8000-000000000321'; x jsonb; stamp timestamptz;begin
 if public.jc_register_subscription(i,'CI','Test','+22670000000','ci@example.invalid','Netflix','2026-01-31',1,'',null)<>i then raise exception 'Create';end if;
 x:=public.jc_subscription_register('ci@example.invalid','all',0);
 if x->>'count'<>'1' or x->'rows'->0->>'expires_on'<>'2026-02-28' then raise exception 'Calendar';end if;
 if public.jc_register_subscription(i,'CI','Test','+22670000000','ci@example.invalid','Netflix','2026-01-31',1,'',null)<>i then raise exception 'Replay';end if;
 begin perform public.jc_register_subscription(i,'Changed','','','','Netflix','2026-01-31',1,'',null);raise exception 'Stale edit';exception when raise_exception then if sqlerrm<>'Record changed' then raise;end if;end;
 stamp:=(x->'rows'->0->>'updated_at')::timestamptz;
 perform public.jc_register_subscription(i,'CI','Test','+22670000000','ci@example.invalid','Netflix','2026-01-31',3,'',stamp);
 x:=public.jc_subscription_register('ci@example.invalid','all',0);
 if x->'rows'->0->>'expires_on'<>'2026-04-30' then raise exception 'Edit';end if;
 perform public.jc_archive_registered_subscription(i,(x->'rows'->0->>'updated_at')::timestamptz);
 if public.jc_subscription_register('ci@example.invalid','all',0)->>'count'<>'0' or public.jc_subscription_register('ci@example.invalid','archived',0)->>'count'<>'1' then raise exception 'Archive';end if;
 begin perform * from jc_private.subscription_register;raise exception 'Private table readable';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
 begin perform public.jc_subscription_register('','all',0);raise exception 'Operator access';exception when insufficient_privilege then null;end;
end$$;
reset role;
set role anon;
do $$begin
 begin perform public.jc_subscription_register('','all',0);raise exception 'Anonymous access';exception when insufficient_privilege then null;end;
end$$;
reset role;
