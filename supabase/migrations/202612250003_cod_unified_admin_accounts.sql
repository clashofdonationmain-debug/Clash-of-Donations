-- COD unified admin accounts: one owner and one higher-secondary account.
create table if not exists public.cod_admin_accounts (
  id bigint generated always as identity primary key,
  username text not null unique,
  role text not null check (role in ('owner','secondary')),
  salt text not null,
  password_hash text not null,
  iterations integer not null default 310000 check (iterations >= 100000),
  active boolean not null default true,
  session_version integer not null default 1,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists cod_admin_accounts_one_owner on public.cod_admin_accounts(role) where role = 'owner';
create unique index if not exists cod_admin_accounts_one_secondary on public.cod_admin_accounts(role) where role = 'secondary';
insert into public.cod_admin_accounts(username,role,salt,password_hash,iterations)
select username,'owner',salt,password_hash,greatest(iterations,100000) from public.cod_admin_credentials where id=1
on conflict do nothing;
create table if not exists public.cod_admin_audit_log (
  id bigint generated always as identity primary key,
  admin_username text not null,
  admin_role text not null check (admin_role in ('owner','secondary')),
  action text not null,
  target_type text,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists cod_admin_audit_log_created_at_idx on public.cod_admin_audit_log(created_at desc);
create index if not exists cod_admin_audit_log_actor_idx on public.cod_admin_audit_log(admin_username,created_at desc);
alter table public.cod_admin_accounts enable row level security;
alter table public.cod_admin_audit_log enable row level security;
revoke all on public.cod_admin_accounts from anon, authenticated;
revoke all on public.cod_admin_audit_log from anon, authenticated;
grant all on public.cod_admin_accounts to service_role;
grant all on public.cod_admin_audit_log to service_role;
