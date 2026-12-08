create table jc_private.direct_accounts (
 method text primary key check(method in ('wave','orange','moov','mtn')),
 recipient text not null check(recipient ~ '^\+[1-9][0-9]{7,14}$'),
 holder text not null check(length(trim(holder)) between 2 and 100),
 enabled boolean not null default false,
 changed_at timestamptz not null default now(),
 actor uuid not null references auth.users(id)
);
alter table jc_private.direct_accounts enable row level security;
revoke all on jc_private.direct_accounts from public,anon,authenticated;
