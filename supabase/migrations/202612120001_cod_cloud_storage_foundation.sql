-- COD Cloud storage metadata foundation.
-- Forward-only cutover: existing Supabase Storage objects are intentionally untouched.
-- No provider credentials belong in this database.

create table if not exists public.cod_storage_objects (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('tigris','filebase','coritan','supabase_legacy')),
  bucket_name text not null,
  object_key text not null,
  original_name text,
  content_type text,
  size_bytes bigint not null check (size_bytes >= 0),
  sha256 text,
  status text not null default 'active'
    check (status in ('active','pending_delete','deleted','failed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  deleted_at timestamptz,
  unique (provider, bucket_name, object_key)
);

create index if not exists cod_storage_objects_expiry_idx
  on public.cod_storage_objects (expires_at)
  where status = 'active' and expires_at is not null;

create index if not exists cod_storage_objects_provider_usage_idx
  on public.cod_storage_objects (provider, status);

alter table public.cod_storage_objects enable row level security;
revoke all on table public.cod_storage_objects from public, anon, authenticated;
grant all on table public.cod_storage_objects to service_role;

create table if not exists public.cod_storage_pool_settings (
  id integer primary key check (id = 1),
  enabled boolean not null default false,
  cutover_at timestamptz,
  tigris_limit_bytes bigint not null default 5368709120,
  filebase_limit_bytes bigint not null default 5368709120,
  coritan_limit_bytes bigint not null default 10737418240,
  safety_percent integer not null default 90
    check (safety_percent between 50 and 95),
  updated_at timestamptz not null default now()
);

alter table public.cod_storage_pool_settings enable row level security;
revoke all on table public.cod_storage_pool_settings from public, anon, authenticated;
grant all on table public.cod_storage_pool_settings to service_role;

insert into public.cod_storage_pool_settings (id, enabled)
values (1, false)
on conflict (id) do nothing;

-- Important:
-- 1. This migration does not move, rename, or delete existing Supabase files.
-- 2. New uploads must remain on the existing path until the explicit cutover flag is enabled.
-- 3. An object may be marked deleted only after the provider confirms physical deletion.
-- 4. Provider quota checks must fail closed; never silently fall back to paid overage.
-- 5. Do not expire/delete season or player database rows through this object table.
