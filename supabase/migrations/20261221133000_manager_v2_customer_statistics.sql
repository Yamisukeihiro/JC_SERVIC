-- Monthly customer indicators from the canonical register. No payment data or PII.
-- All counts use distinct customer IDs and the Burkina Faso / UTC calendar.
create function jc_private.customer_statistics_v2(p_year integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date := (now() at time zone 'UTC')::date;
  result jsonb;
begin
  if auth.uid() is null or jc_private.staff_role() is distinct from 'owner' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_year is null or p_year < 2000 or p_year > extract(year from today) then
    raise exception 'Invalid statistics year' using errcode='22023';
  end if;
  with months as (
    -- Include December of the preceding year to compare January.
    select value::date as month_start,
      least((value + interval '1 month')::date, today + 1) as cutoff
    from generate_series(make_date(p_year-1,12,1)::timestamp,
      least(make_date(p_year,12,1),date_trunc('month',today)::date)::timestamp,
      interval '1 month') value
  ), periods as (
    select s.customer_id,p.starts_on,p.ends_on,p.previous_period_id,p.activation_state
    from jc_private.subscriptions_v2 s
    join jc_private.subscription_periods_v2 p on p.subscription_id=s.id
    where p.activation_state <> 'cancelled' and p.starts_on <= today
      and s.state <> 'draft'
  ), firsts as (
    select customer_id,min(starts_on) as first_start from periods group by customer_id
  ), monthly as (
    select m.month_start,
      count(distinct p.customer_id) filter(where p.starts_on >= m.month_start) as customers,
      count(distinct p.customer_id) filter(where f.first_start >= m.month_start) as new_customers,
      count(distinct p.customer_id) filter(where p.starts_on >= m.month_start
        and p.previous_period_id is not null) as renewed,
      count(distinct p.customer_id) filter(where p.activation_state='activated') as covered
    from months m
    left join periods p on p.starts_on < m.cutoff and p.ends_on > m.month_start
    left join firsts f on f.customer_id=p.customer_id
    group by m.month_start
  )
  select jsonb_build_object('today',today,'year',p_year,'months',
    coalesce(jsonb_agg(jsonb_build_object(
      'month',to_char(month_start,'YYYY-MM'),'customers',customers,
      'new_customers',new_customers,'renewed',renewed,'covered',covered
    ) order by month_start),'[]'::jsonb))
  into result from monthly;
  return result;
end $$;
revoke all on function jc_private.customer_statistics_v2(integer) from public,anon,authenticated;
grant execute on function jc_private.customer_statistics_v2(integer) to authenticated;

create function public.jc_customer_statistics_v2(p_year integer)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jc_private.customer_statistics_v2(p_year)
$$;
revoke all on function public.jc_customer_statistics_v2(integer) from public,anon,authenticated;
grant execute on function public.jc_customer_statistics_v2(integer) to authenticated;
