create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- COD Cloud paid access: private per-user ID quota, fixed/custom duration, manual payment approval.
-- This migration is intentionally added to the open foundation PR only; it is not applied to production.

create table if not exists public.cod_cloud_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.cod_cloud_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 60),
  price_inr integer not null check (price_inr >= 0),
  max_ids integer not null check (max_ids between 1 and 100000),
  duration_days integer check (duration_days is null or duration_days between 1 and 3650),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.cod_cloud_usage (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stored_id_count integer not null default 0 check (stored_id_count >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.cod_cloud_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id uuid references public.cod_cloud_plans(id) on delete set null,
  max_ids integer not null check (max_ids between 1 and 100000),
  starts_at timestamptz not null,
  expires_at timestamptz not null,
  status text not null default 'active' check (status in ('active','suspended','revoked')),
  amount_paid_inr integer not null default 0 check (amount_paid_inr >= 0),
  payment_id uuid,
  notes text not null default '',
  created_by text not null,
  created_at timestamptz not null default now(),
  check (expires_at > starts_at)
);

create index if not exists cod_cloud_subscriptions_user_expiry_idx
  on public.cod_cloud_subscriptions (user_id, expires_at desc);

create table if not exists public.cod_cloud_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id uuid references public.cod_cloud_plans(id) on delete set null,
  amount_inr integer not null check (amount_inr >= 0),
  method text not null default 'manual' check (method = 'manual'),
  status text not null default 'verified' check (status in ('pending','verified','rejected')),
  reference text not null default '',
  admin_note text not null default '',
  reviewed_by text not null,
  reviewed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

alter table public.cod_cloud_subscriptions
  add constraint cod_cloud_subscriptions_payment_id_fkey
  foreign key (payment_id) references public.cod_cloud_payments(id) on delete set null;

create index if not exists cod_cloud_payments_user_created_idx
  on public.cod_cloud_payments (user_id, created_at desc);

-- Existing Auth accounts also receive a profile and an empty usage counter.
insert into public.cod_cloud_profiles (user_id, email)
select id, coalesce(email, '') from auth.users
on conflict (user_id) do update set email = excluded.email;

insert into public.cod_cloud_usage (user_id, stored_id_count)
select id, 0 from auth.users
on conflict (user_id) do nothing;

-- User ID contents are not stored in these administrative tables.
-- Only the count is available to the admin panel. Actual user-owned records
-- will be handled by a separate owner-scoped API and will never be returned here.

create or replace function private.cod_cloud_sync_auth_profile()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.cod_cloud_profiles (user_id, email)
  values (new.id, coalesce(new.email, ''))
  on conflict (user_id) do update set email = excluded.email;

  insert into public.cod_cloud_usage (user_id, stored_id_count)
  values (new.id, 0)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

revoke all on function private.cod_cloud_sync_auth_profile() from public, anon, authenticated;

drop trigger if exists cod_cloud_auth_user_created on auth.users;
create trigger cod_cloud_auth_user_created
after insert or update of email on auth.users
for each row execute function private.cod_cloud_sync_auth_profile();

-- Admin-only atomic grant: the API calls this only after an admin explicitly
-- confirms that the manual payment was checked.
create or replace function public.cod_cloud_admin_grant_subscription(
  p_user_id uuid,
  p_plan_id uuid,
  p_max_ids integer,
  p_starts_at timestamptz,
  p_expires_at timestamptz,
  p_amount_inr integer,
  p_reference text,
  p_admin_note text,
  p_admin_username text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_payment_id uuid;
  v_subscription_id uuid;
begin
  if p_user_id is null
     or p_max_ids < 1 or p_max_ids > 100000
     or p_amount_inr < 0
     or p_starts_at is null
     or p_expires_at is null
     or p_expires_at <= p_starts_at
     or length(coalesce(p_admin_username, '')) = 0 then
    raise exception 'Invalid subscription details';
  end if;

  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'App user not found';
  end if;

  if p_plan_id is not null and not exists (
    select 1 from public.cod_cloud_plans p where p.id = p_plan_id and p.is_active = true
  ) then
    raise exception 'Selected plan is unavailable';
  end if;

  insert into public.cod_cloud_payments (
    user_id, plan_id, amount_inr, method, status, reference,
    admin_note, reviewed_by, reviewed_at
  ) values (
    p_user_id, p_plan_id, p_amount_inr, 'manual', 'verified',
    left(coalesce(p_reference, ''), 160),
    left(coalesce(p_admin_note, ''), 500),
    p_admin_username, now()
  ) returning id into v_payment_id;

  update public.cod_cloud_subscriptions
  set status = 'revoked',
      notes = concat_ws(E'\n', nullif(notes, ''), 'Replaced by a newer admin-approved subscription.')
  where user_id = p_user_id and status = 'active';

  insert into public.cod_cloud_subscriptions (
    user_id, plan_id, max_ids, starts_at, expires_at, status,
    amount_paid_inr, payment_id, notes, created_by
  ) values (
    p_user_id, p_plan_id, p_max_ids, p_starts_at, p_expires_at, 'active',
    p_amount_inr, v_payment_id, left(coalesce(p_admin_note, ''), 500), p_admin_username
  ) returning id into v_subscription_id;

  return jsonb_build_object(
    'ok', true,
    'payment_id', v_payment_id,
    'subscription_id', v_subscription_id
  );
end;
$$;

revoke all on function public.cod_cloud_admin_grant_subscription(uuid,uuid,integer,timestamptz,timestamptz,integer,text,text,text)
  from public, anon, authenticated;
grant execute on function public.cod_cloud_admin_grant_subscription(uuid,uuid,integer,timestamptz,timestamptz,integer,text,text,text)
  to service_role;

alter table public.cod_cloud_profiles enable row level security;
alter table public.cod_cloud_plans enable row level security;
alter table public.cod_cloud_usage enable row level security;
alter table public.cod_cloud_subscriptions enable row level security;
alter table public.cod_cloud_payments enable row level security;

revoke all on public.cod_cloud_profiles, public.cod_cloud_plans, public.cod_cloud_usage,
  public.cod_cloud_subscriptions, public.cod_cloud_payments from anon, authenticated;
grant all on public.cod_cloud_profiles, public.cod_cloud_plans, public.cod_cloud_usage,
  public.cod_cloud_subscriptions, public.cod_cloud_payments to service_role;
