alter table public.clan_requests
  add column if not exists category text not null default 'ac'
  check (category in ('ac', 'fair', 'private'));
