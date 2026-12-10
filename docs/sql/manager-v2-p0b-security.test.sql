-- P0-B acceptance checks, run after candidate on an isolated database.
-- No client data read or modified.
do $$
declare t text; target regclass;
begin
 foreach t in array array['services_v2','plans_v2','subscriptions_v2','subscription_periods_v2','subscription_events_v2','subscription_import_ledger_v2']
 loop
  target:=to_regclass('jc_private.'||t);
  if target is null then raise exception 'Missing %',t; end if;
  if not exists(select 1 from pg_class where oid=target and relrowsecurity) then raise exception 'RLS missing: %',t; end if;
  if has_table_privilege('anon',target,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    or has_table_privilege('authenticated',target,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  then raise exception 'Browser role has direct privileges: %',t; end if;
 end loop;
 if not exists(select 1 from pg_trigger where tgrelid='jc_private.subscription_periods_v2'::regclass and tgname='validate_subscription_period_v2' and tgenabled='O') then raise exception 'Period validation trigger absent'; end if;
 if has_function_privilege('anon','jc_private.validate_subscription_period_v2()','EXECUTE')
 or has_function_privilege('authenticated','jc_private.validate_subscription_period_v2()','EXECUTE') then raise exception 'Trigger function exposed'; end if;
end $$;
-- Remaining integration tests need an isolated DB with synthetic customer and actor:
-- 1. Invalid dates, overlap, cross-subscription renewal, mismatched plan and order customer => rejected.
-- 2. A second import of the same source/legacy id => rejected by PK, no duplicate.
-- 3. Adjacent periods => accepted; earlier date/price updates => rejected.
-- 4. Activation without actor/date => rejected. No financial row created.
-- 5. Test concurrency, event atomicity and role enforcement when write RPCs are implemented.
