-- Private cash movement ledger. No payment execution, no accounting profit assertion.
begin;
create table jc_private.expenses(
 id uuid primary key, amount integer not null check(amount>0),
 category text not null check(category in ('supplier','hosting','communication','marketing','other')),
 paid_on date not null, description text not null check(length(description) between 3 and 200),
 reference text not null check(length(reference) between 3 and 120),
 actor uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(reference)
);
create index expenses_paid_on_idx on jc_private.expenses(paid_on,id);
create index expenses_actor_idx on jc_private.expenses(actor);
alter table jc_private.expenses enable row level security;
revoke all on jc_private.expenses from public,anon,authenticated;
create table jc_private.expense_voids(
 expense_id uuid primary key references jc_private.expenses(id),
 reason text not null check(length(reason) between 3 and 200),
 actor uuid not null references auth.users(id), created_at timestamptz not null default now()
);
create index expense_voids_actor_idx on jc_private.expense_voids(actor);
alter table jc_private.expense_voids enable row level security;
revoke all on jc_private.expense_voids from public,anon,authenticated;
create function jc_private.jc_record_expense(p_request uuid,p_amount integer,p_category text,p_paid_on date,p_description text,p_reference text) returns uuid
language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); prior jc_private.expenses%rowtype;
begin
 if a is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if p_request is null or p_amount is null or p_amount<1 or p_category is null or p_category not in ('supplier','hosting','communication','marketing','other') or p_paid_on is null or p_paid_on<'2000-01-01'::date or p_paid_on>(now() at time zone 'UTC')::date or p_description is null or length(trim(p_description)) not between 3 and 200 or p_reference is null or length(trim(p_reference)) not between 3 and 120 then raise exception 'Invalid expense';end if;
 perform pg_advisory_xact_lock(hashtextextended('jc-expense:'||p_request::text,0));
 select * into prior from jc_private.expenses where id=p_request;
 if found then
  if prior.actor=a and prior.amount=p_amount and prior.category=p_category and prior.paid_on=p_paid_on and prior.description=trim(p_description) and prior.reference=trim(p_reference) then return prior.id;end if;
  raise exception 'Request already used';
 end if;
 insert into jc_private.expenses(id,amount,category,paid_on,description,reference,actor) values(p_request,p_amount,p_category,p_paid_on,trim(p_description),trim(p_reference),a);
 insert into public.jc_audit(actor,action,entity_id) values(a,'expense.recorded',p_request);
 return p_request;
end $$;
create function jc_private.jc_void_expense(p_id uuid,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); prior jc_private.expense_voids%rowtype;
begin
 if a is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if p_id is null or p_reason is null or length(trim(p_reason)) not between 3 and 200 then raise exception 'Invalid correction';end if;
 perform 1 from jc_private.expenses where id=p_id for update;
 if not found then raise exception 'Unknown expense';end if;
 select * into prior from jc_private.expense_voids where expense_id=p_id;
 if found then
  if prior.actor=a and prior.reason=trim(p_reason) then return p_id;end if;
  raise exception 'Expense already voided';
 end if;
 insert into jc_private.expense_voids(expense_id,reason,actor) values(p_id,trim(p_reason),a);
 insert into public.jc_audit(actor,action,entity_id) values(a,'expense.voided',p_id);
 return p_id;
end $$;
create function jc_private.jc_finance_snapshot(p_from date,p_to date,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare answer jsonb;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if p_from is null or p_to is null or p_from<'2000-01-01'::date or p_to<p_from or p_to-p_from>365 or p_to>(now() at time zone 'UTC')::date or p_offset is null or p_offset<0 then raise exception 'Invalid finance period';end if;
 with period_expenses as (
 select e.id,e.amount,e.category,e.paid_on,e.description,e.reference,v.created_at as voided_at,v.reason as void_reason
 from jc_private.expenses e left join jc_private.expense_voids v on v.expense_id=e.id
 where e.paid_on between p_from and p_to
 ), totals as (
 select coalesce(sum(amount) filter(where voided_at is null),0) as spent,count(*) as expense_count from period_expenses
 ), receipts as (
 select coalesce(sum(amount),0) as received from public.jc_payments where verified_at>=p_from::timestamp at time zone 'UTC' and verified_at<(p_to+1)::timestamp at time zone 'UTC'
 ), page as (
 select * from period_expenses order by paid_on desc,id offset p_offset limit 30
 )
 select jsonb_build_object('from',p_from,'to',p_to,'received',r.received,'spent',t.spent,'net',r.received-t.spent,'count',t.expense_count,'rows',coalesce((select jsonb_agg(to_jsonb(p) order by p.paid_on desc,p.id) from page p),'[]'::jsonb)) into answer from totals t cross join receipts r;
 return answer;
end $$;
revoke all on function jc_private.jc_record_expense(uuid,integer,text,date,text,text),jc_private.jc_void_expense(uuid,text),jc_private.jc_finance_snapshot(date,date,integer) from public,anon,authenticated;
grant execute on function jc_private.jc_record_expense(uuid,integer,text,date,text,text),jc_private.jc_void_expense(uuid,text),jc_private.jc_finance_snapshot(date,date,integer) to authenticated;
create function public.jc_record_expense(p_request uuid,p_amount integer,p_category text,p_paid_on date,p_description text,p_reference text) returns uuid language sql security invoker set search_path='' as $$select jc_private.jc_record_expense(p_request,p_amount,p_category,p_paid_on,p_description,p_reference)$$;
create function public.jc_void_expense(p_id uuid,p_reason text) returns uuid language sql security invoker set search_path='' as $$select jc_private.jc_void_expense(p_id,p_reason)$$;
create function public.jc_finance_snapshot(p_from date,p_to date,p_offset integer) returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.jc_finance_snapshot(p_from,p_to,p_offset)$$;
revoke all on function public.jc_record_expense(uuid,integer,text,date,text,text),public.jc_void_expense(uuid,text),public.jc_finance_snapshot(date,date,integer) from public,anon,authenticated;
grant execute on function public.jc_record_expense(uuid,integer,text,date,text,text),public.jc_void_expense(uuid,text),public.jc_finance_snapshot(date,date,integer) to authenticated;
commit;
