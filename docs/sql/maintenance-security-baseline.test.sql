\set ON_ERROR_STOP on
-- Read-only invariant checks. Runs against the isolated CI database, never production.
begin read only;
do $$
declare
  bad text;
begin
  select string_agg(format('%I.%I',n.nspname,c.relname),', ' order by n.nspname,c.relname)
    into bad
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname in ('public','jc_private') and c.relkind in ('r','p')
    and not c.relrowsecurity;
  if bad is not null then
    raise exception 'RLS missing: %',bad;
  end if;
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='jc_private' and c.relkind in ('r','p')) then
    raise exception 'Private schema is missing or empty';
  end if;
  select string_agg(format('%I.%I',n.nspname,c.relname),', ' order by c.relname)
    into bad
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='jc_private' and c.relkind in ('r','p')
    and (has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or has_any_column_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
      or has_any_column_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,REFERENCES'));
  if bad is not null then
    raise exception 'Unexpected direct private-table grants: %',bad;
  end if;
end $$;
rollback;
\echo 'Security baseline: RLS and private-table access checks passed'
