create or replace function public.cod_season_player_latest(
  p_clan_tag text,
  p_start timestamptz,
  p_end timestamptz
)
returns table (
  player_tag text,
  player_name text,
  exp_level integer,
  donations integer,
  donations_received integer,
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
  from public.player_snapshots ps
  where ps.clan_tag = p_clan_tag
    and ps.captured_at >= p_start
    and ps.captured_at < p_end
  order by ps.player_tag, ps.captured_at desc;
$$;

revoke all on function public.cod_season_player_latest(text,timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.cod_season_player_latest(text,timestamptz,timestamptz) to service_role;
