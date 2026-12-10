-- Private manual subscription register; does not create orders or payments.
create table jc_private.subscription_register(
 id uuid primary key, last_name text not null check(length(trim(last_name)) between 1 and 100),
 first_name text not null default '' check(length(first_name)<=100),
 phone text not null default '' check(phone='' or phone ~ '^\+[1-9][0-9]{7,14}$'),
 assigned_email text not null default '' check(length(assigned_email)<=254 and (assigned_email='' or assigned_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')),
 service text not null check(length(trim(service)) between 1 and 120),
 starts_on date not null check(starts_on between date '2000-01-01' and date '2100-01-01'),
 months int not null check(months between 1 and 24),
 expires_on date generated always as ((starts_on+make_interval(months=>months))::date) stored,
 note text not null default '' check(length(note)<=500),
 archived boolean not null default false,
 updated_at timestamptz not null default now(), created_by uuid not null references auth.users(id)
);
alter table jc_private.subscription_register enable row level security;
revoke all on jc_private.subscription_register from public,anon,authenticated;
create index subscription_register_due_idx on jc_private.subscription_register(archived,expires_on,id);
create function jc_private.jc_register_subscription(p_id uuid,p_last text,p_first text,p_phone text,p_email text,p_service text,p_start date,p_months int,p_note text,p_expected timestamptz) returns uuid
language plpgsql security definer set search_path='' as $$
declare old jc_private.subscription_register%rowtype;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if p_id is null or p_last is null or p_first is null or p_phone is null or p_email is null or p_service is null or p_start is null or p_months is null or p_note is null then raise exception 'Invalid subscription';end if;
 perform pg_advisory_xact_lock(hashtextextended('jc-register:'||p_id::text,0));
 select * into old from jc_private.subscription_register where id=p_id for update;
 if found then
  if old.archived then raise exception 'Archived subscription';end if;
  if (old.last_name,old.first_name,old.phone,old.assigned_email,old.service,old.starts_on,old.months,old.note) is not distinct from (trim(p_last),trim(p_first),trim(p_phone),trim(p_email),trim(p_service),p_start,p_months,trim(p_note)) then return p_id;end if;
  if p_expected is distinct from old.updated_at then raise exception 'Record changed';end if;
  update jc_private.subscription_register set last_name=trim(p_last),first_name=trim(p_first),phone=trim(p_phone),assigned_email=trim(p_email),service=trim(p_service),starts_on=p_start,months=p_months,note=trim(p_note),updated_at=clock_timestamp() where id=p_id;
  insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'subscription.register_updated',p_id);
 else
  if p_expected is not null then raise exception 'Record missing';end if;
  perform pg_advisory_xact_lock(hashtextextended('jc-register-capacity',0));
  if (select count(*) from jc_private.subscription_register)>=10000 then raise exception 'Register capacity';end if;
  insert into jc_private.subscription_register(id,last_name,first_name,phone,assigned_email,service,starts_on,months,note,created_by) values(p_id,trim(p_last),trim(p_first),trim(p_phone),trim(p_email),trim(p_service),p_start,p_months,trim(p_note),auth.uid());
  insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'subscription.register_created',p_id);
 end if;
 return p_id;
end $$;
create function jc_private.jc_archive_registered_subscription(p_id uuid,p_expected timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare old jc_private.subscription_register%rowtype;
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 select * into old from jc_private.subscription_register where id=p_id for update;
 if not found then raise exception 'Record missing';end if;
 if old.archived then return;end if;
 if p_expected is distinct from old.updated_at then raise exception 'Record changed';end if;
 update jc_private.subscription_register set archived=true,updated_at=clock_timestamp() where id=p_id;
 insert into public.jc_audit(actor,action,entity_id) values(auth.uid(),'subscription.register_archived',p_id);
end $$;
create function jc_private.jc_subscription_register(p_query text,p_filter text,p_offset int) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare d date:=(now() at time zone 'UTC')::date; q text:=lower(trim(coalesce(p_query,'')));
begin
 if auth.uid() is null or coalesce(jc_private.staff_role(),'')<>'owner' then raise exception 'Access denied' using errcode='42501';end if;
 if length(q)>120 or p_filter is null or p_filter not in ('all','expired','due','active','planned','archived') or p_offset is null or p_offset<0 then raise exception 'Invalid filter';end if;
 return (with filtered as (
  select id,last_name,first_name,phone,assigned_email,service,starts_on,months,expires_on,note,archived,updated_at from jc_private.subscription_register
  where (case when p_filter='archived' then archived else not archived end)
  and (q='' or strpos(lower(concat_ws(' ',last_name,first_name,phone,assigned_email,service)),q)>0)
  and (p_filter in ('all','archived') or (p_filter='expired' and expires_on<=d) or (p_filter='due' and starts_on<=d and expires_on>d and expires_on<=d+7) or (p_filter='active' and starts_on<=d and expires_on>d+7) or (p_filter='planned' and starts_on>d))
 ), rows as (select * from filtered order by expires_on,id offset p_offset limit 30)
 select jsonb_build_object('today',d,'count',(select count(*) from filtered),'expired',(select count(*) from jc_private.subscription_register where not archived and expires_on<=d),'due',(select count(*) from jc_private.subscription_register where not archived and starts_on<=d and expires_on>d and expires_on<=d+7),'rows',coalesce((select jsonb_agg(to_jsonb(rows) order by expires_on,id) from rows),'[]'::jsonb)));
end $$;
revoke all on function jc_private.jc_register_subscription(uuid,text,text,text,text,text,date,int,text,timestamptz),jc_private.jc_archive_registered_subscription(uuid,timestamptz),jc_private.jc_subscription_register(text,text,int) from public,anon,authenticated;
grant execute on function jc_private.jc_register_subscription(uuid,text,text,text,text,text,date,int,text,timestamptz),jc_private.jc_archive_registered_subscription(uuid,timestamptz),jc_private.jc_subscription_register(text,text,int) to authenticated;
create function public.jc_register_subscription(p_id uuid,p_last text,p_first text,p_phone text,p_email text,p_service text,p_start date,p_months int,p_note text,p_expected timestamptz) returns uuid language sql security invoker set search_path='' as $$select jc_private.jc_register_subscription(p_id,p_last,p_first,p_phone,p_email,p_service,p_start,p_months,p_note,p_expected)$$;
create function public.jc_archive_registered_subscription(p_id uuid,p_expected timestamptz) returns void language sql security invoker set search_path='' as $$select jc_private.jc_archive_registered_subscription(p_id,p_expected)$$;
create function public.jc_subscription_register(p_query text,p_filter text,p_offset int) returns jsonb language sql stable security invoker set search_path='' as $$select jc_private.jc_subscription_register(p_query,p_filter,p_offset)$$;
revoke all on function public.jc_register_subscription(uuid,text,text,text,text,text,date,int,text,timestamptz),public.jc_archive_registered_subscription(uuid,timestamptz),public.jc_subscription_register(text,text,int) from public,anon,authenticated;
grant execute on function public.jc_register_subscription(uuid,text,text,text,text,text,date,int,text,timestamptz),public.jc_archive_registered_subscription(uuid,timestamptz),public.jc_subscription_register(text,text,int) to authenticated;
