-- COD hidden web admin credentials. Run once in Supabase SQL Editor.
create table if not exists public.cod_admin_credentials (
  id integer primary key check (id = 1),
  username text not null unique,
  salt text not null,
  password_hash text not null,
  iterations integer not null default 310000,
  updated_at timestamptz not null default now()
);
alter table public.cod_admin_credentials enable row level security;
revoke all on public.cod_admin_credentials from anon, authenticated;
grant all on public.cod_admin_credentials to service_role;
