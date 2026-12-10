#!/usr/bin/env bash
set -euo pipefail
# Disposable GitHub Actions database only; no production credentials.
[[ "${PGDATABASE:-}" == "jc_test" && "${PGHOST:-}" == "localhost" ]] || exit 1
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
psql -X -v ON_ERROR_STOP=1 <<'SQL'
insert into public.jc_customers(id,name,phone,created_by) values('00000000-0000-4000-8000-000000000081','Concurrency CI','','00000000-0000-0000-0000-000000000001');
insert into jc_private.subscriptions_v2(id,customer_id,historical_label,source,state) values('00000000-0000-4000-8000-000000000082','00000000-0000-4000-8000-000000000081','Concurrency CI','manual','open');
SQL
psql -X -v ON_ERROR_STOP=1 >"$tmp/a.log" 2>&1 <<'SQL' &
begin;
insert into jc_private.subscription_periods_v2(subscription_id,starts_on,ends_on) values('00000000-0000-4000-8000-000000000082',date '2030-01-01',date '2030-02-01');
\echo READY
select pg_sleep(5);
commit;
SQL
a=$!
for i in $(seq 1 50); do grep -q READY "$tmp/a.log" && break; sleep 0.1; done
grep -q READY "$tmp/a.log" || { cat "$tmp/a.log"; wait "$a" || true; exit 1; }
if psql -X -v ON_ERROR_STOP=1 >"$tmp/b.log" 2>&1 <<'SQL'
begin;
set local lock_timeout='15s';
insert into jc_private.subscription_periods_v2(subscription_id,starts_on,ends_on) values('00000000-0000-4000-8000-000000000082',date '2030-01-15',date '2030-02-15');
commit;
SQL
then echo "Concurrent overlap accepted"; wait "$a"; exit 1; fi
wait "$a"
grep -q 'Overlapping subscription periods' "$tmp/b.log" || { cat "$tmp/b.log"; exit 1; }
[[ "$(psql -X -At -c "select count(*) from jc_private.subscription_periods_v2 where subscription_id='00000000-0000-4000-8000-000000000082'")" == 1 ]]
echo 'Concurrent overlapping write rejected; one period committed.'
