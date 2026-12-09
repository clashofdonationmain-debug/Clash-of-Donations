-- Compact high-frequency player snapshots into one row per player per 10-minute window.
-- Keep hourly/daily baselines accurate while avoiding a row for every donation change.
alter table public.player_snapshots
  add column if not exists snapshot_bucket timestamptz
  generated always as (
    date_bin(interval '10 minutes', captured_at, timestamptz '2000-01-01 00:00:00+00')
  ) stored;

with ranked as (
  select id,
         row_number() over (
           partition by clan_tag, player_tag, snapshot_bucket
           order by captured_at desc, id desc
         ) as rn
  from public.player_snapshots
)
delete from public.player_snapshots p
using ranked r
where p.id = r.id and r.rn > 1;

create unique index if not exists player_snapshots_clan_player_bucket_uidx
  on public.player_snapshots (clan_tag, player_tag, snapshot_bucket);

-- Compact monthly season record: one latest counter row per player per clan per COD season.
create table if not exists public.cod_season_player_latest (
  season_key text not null,
  clan_tag text not null,
  player_tag text not null,
  player_name text not null default '',
  exp_level integer not null default 0,
  town_hall_level integer,
  donations bigint not null default 0,
  donations_received bigint not null default 0,
  captured_at timestamptz not null default now(),
  primary key (season_key, clan_tag, player_tag)
);

alter table public.cod_season_player_latest enable row level security;
grant all on table public.cod_season_player_latest to service_role;
create index if not exists cod_season_player_latest_clan_captured_idx
  on public.cod_season_player_latest (clan_tag, captured_at desc);

-- Backfill the active season before detailed snapshots are pruned.
insert into public.cod_season_player_latest (
  season_key, clan_tag, player_tag, player_name, exp_level,
  town_hall_level, donations, donations_received, captured_at
)
select distinct on (ps.clan_tag, ps.player_tag)
  coalesce(settings.season_key, 'COD'), ps.clan_tag, ps.player_tag,
  ps.player_name, ps.exp_level, ps.town_hall_level,
  ps.donations, ps.donations_received, ps.captured_at
from public.player_snapshots ps
cross join (select season_key, season_start_at, season_end_at from public.cod_site_settings where id=1) settings
where ps.captured_at >= coalesce(settings.season_start_at, now() - interval '30 days')
  and ps.captured_at < coalesce(settings.season_end_at, now() + interval '1 day')
order by ps.clan_tag, ps.player_tag, ps.captured_at desc
on conflict (season_key, clan_tag, player_tag) do update set
  player_name=excluded.player_name,
  exp_level=excluded.exp_level,
  town_hall_level=excluded.town_hall_level,
  donations=excluded.donations,
  donations_received=excluded.donations_received,
  captured_at=excluded.captured_at
where excluded.captured_at >= public.cod_season_player_latest.captured_at;

create or replace function public.cod_season_player_latest(
  p_clan_tag text,
  p_start timestamptz,
  p_end timestamptz
)
returns table (
  player_tag text,
  player_name text,
  exp_level integer,
  donations bigint,
  donations_received bigint,
  captured_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select distinct on (ps.player_tag)
    ps.player_tag,
    ps.player_name,
    ps.exp_level,
    ps.donations,
    ps.donations_received,
    ps.captured_at
  from public.cod_season_player_latest ps
  where ps.clan_tag = p_clan_tag
    and ps.captured_at >= p_start
    and ps.captured_at < p_end
  order by ps.player_tag, ps.captured_at desc;
$$;

revoke all on function public.cod_season_player_latest(text,timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.cod_season_player_latest(text,timestamptz,timestamptz) to service_role;


-- Record one immutable final capture per clan and COD season.
create table if not exists public.cod_season_freeze_status (
  season_key text not null,
  clan_tag text not null,
  frozen_at timestamptz not null,
  player_count integer not null default 0,
  ok boolean not null default false,
  primary key (season_key, clan_tag)
);
alter table public.cod_season_freeze_status enable row level security;
grant all on table public.cod_season_freeze_status to service_role;
create index if not exists cod_season_freeze_status_frozen_at_idx
  on public.cod_season_freeze_status (frozen_at desc);
