create or replace function public.cod_clan_detail_snapshots(
  p_clan_tag text,
  p_now timestamp with time zone,
  p_hourly_start timestamp with time zone,
  p_daily_start timestamp with time zone,
  p_tracking_start timestamp with time zone
)
returns jsonb
language sql
stable
set search_path to 'public'
as $function$
with active_members as (
  select player_tag, coalesce(joined_at, p_tracking_start) as joined_at
  from public.cod_current_members
  where clan_tag = p_clan_tag
),
per_player as (
  select am.player_tag, c.data as current_row, h.data as hour_before_row,
         d.data as day_before_row, ha.data as hour_after_row, da.data as day_after_row
  from active_members am
  left join lateral (
    select jsonb_build_object('player_tag',ps.player_tag,'player_name',ps.player_name,
      'exp_level',ps.exp_level,'donations',ps.donations,
      'donations_received',ps.donations_received,'captured_at',ps.captured_at) as data
    from public.player_snapshots ps
    where ps.clan_tag=p_clan_tag and ps.player_tag=am.player_tag
      and ps.captured_at<=p_now and ps.captured_at>=p_now-interval '15 minutes'
    order by ps.captured_at desc limit 1
  ) c on true
  left join lateral (
    select jsonb_build_object('player_tag',ps.player_tag,'donations',ps.donations,
      'donations_received',ps.donations_received,'captured_at',ps.captured_at) as data
    from public.player_snapshots ps
    where ps.clan_tag=p_clan_tag and ps.player_tag=am.player_tag
      and am.joined_at<=p_hourly_start and ps.captured_at>=p_tracking_start
      and ps.captured_at<=p_hourly_start
    order by ps.captured_at desc limit 1
  ) h on true
  left join lateral (
    select jsonb_build_object('player_tag',ps.player_tag,'donations',ps.donations,
      'donations_received',ps.donations_received,'captured_at',ps.captured_at) as data
    from public.player_snapshots ps
    where ps.clan_tag=p_clan_tag and ps.player_tag=am.player_tag
      and am.joined_at<=p_daily_start and ps.captured_at>=p_tracking_start
      and ps.captured_at<=p_daily_start
    order by ps.captured_at desc limit 1
  ) d on true
  left join lateral (
    select jsonb_build_object('player_tag',ps.player_tag,'donations',ps.donations,
      'donations_received',ps.donations_received,'captured_at',ps.captured_at) as data
    from public.player_snapshots ps
    where ps.clan_tag=p_clan_tag and ps.player_tag=am.player_tag
      and ps.captured_at>=greatest(p_hourly_start,am.joined_at,p_tracking_start)
      and ps.captured_at<=p_now
    order by ps.captured_at asc limit 1
  ) ha on true
  left join lateral (
    select jsonb_build_object('player_tag',ps.player_tag,'donations',ps.donations,
      'donations_received',ps.donations_received,'captured_at',ps.captured_at) as data
    from public.player_snapshots ps
    where ps.clan_tag=p_clan_tag and ps.player_tag=am.player_tag
      and ps.captured_at>=greatest(p_daily_start,am.joined_at,p_tracking_start)
      and ps.captured_at<=p_now
    order by ps.captured_at asc limit 1
  ) da on true
)
select jsonb_build_object(
  'current',coalesce((select jsonb_agg(current_row) from per_player where current_row is not null),'[]'::jsonb),
  'hour_before',coalesce((select jsonb_agg(hour_before_row) from per_player where hour_before_row is not null),'[]'::jsonb),
  'day_before',coalesce((select jsonb_agg(day_before_row) from per_player where day_before_row is not null),'[]'::jsonb),
  'hour_after',coalesce((select jsonb_agg(hour_after_row) from per_player where hour_after_row is not null),'[]'::jsonb),
  'day_after',coalesce((select jsonb_agg(day_after_row) from per_player where day_after_row is not null),'[]'::jsonb)
);
$function$;
