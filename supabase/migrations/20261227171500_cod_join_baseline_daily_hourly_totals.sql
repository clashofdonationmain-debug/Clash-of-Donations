-- Use membership join counters as Daily/Hourly baselines for members who join after a reset boundary.
-- This avoids missing daily/hourly values before a first snapshot exists.
CREATE OR REPLACE FUNCTION public.cod_daily_clan_totals(p_clan_tag text, p_tracking_started_at timestamp with time zone, p_window_start timestamp with time zone, p_recent_after timestamp with time zone, p_first_window boolean)
 RETURNS TABLE(daily_donated bigint, daily_received bigint, complete boolean, players_count bigint, matched_count bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
WITH current_clan AS (
  SELECT 1
  FROM public.clan_snapshots
  WHERE clan_tag = p_clan_tag
    AND captured_at >= p_recent_after
    AND captured_at <= now() + interval '1 minute'
  LIMIT 1
),
roster AS (
  SELECT count(*)::bigint AS roster_count
  FROM public.cod_current_members cm
  WHERE cm.clan_tag = p_clan_tag
    AND cm.last_seen_at >= p_recent_after
    AND cm.last_seen_at <= now() + interval '1 minute'
),
current_players AS (
  SELECT
    cm.player_tag,
    cm.donations,
    cm.donations_received,
    cm.donations_at_join,
    cm.received_at_join,
    cm.joined_at,
    now() AS current_at,
    greatest(p_tracking_started_at, p_window_start, cm.joined_at) AS baseline_start
  FROM public.cod_current_members cm
  WHERE cm.clan_tag = p_clan_tag
    AND cm.last_seen_at >= p_recent_after
    AND cm.last_seen_at <= now() + interval '1 minute'
),
player_changes AS (
  SELECT
    cp.player_tag,
    cp.donations AS current_donations,
    cp.donations_received AS current_received,
    CASE WHEN cp.joined_at > greatest(p_tracking_started_at,p_window_start) THEN cp.donations_at_join ELSE b.donations END AS baseline_donations,
    CASE WHEN cp.joined_at > greatest(p_tracking_started_at,p_window_start) THEN cp.received_at_join ELSE b.donations_received END AS baseline_received,
    (CASE WHEN cp.joined_at > greatest(p_tracking_started_at,p_window_start) THEN cp.donations_at_join IS NOT NULL AND cp.received_at_join IS NOT NULL ELSE b.captured_at IS NOT NULL END) AS baseline_valid
  FROM current_players cp
  LEFT JOIN LATERAL (
    SELECT ps.donations, ps.donations_received, ps.captured_at
    FROM public.player_snapshots ps
    WHERE ps.clan_tag = p_clan_tag
      AND ps.player_tag = cp.player_tag
      AND ps.captured_at >= CASE
        WHEN cp.baseline_start > p_window_start THEN cp.baseline_start
        ELSE greatest(p_tracking_started_at, p_window_start) - interval '15 minutes'
      END
      AND ps.captured_at < cp.current_at
      AND ps.captured_at <= (CASE WHEN cp.baseline_start > p_window_start THEN cp.baseline_start ELSE p_window_start END) + interval '15 minutes'
    ORDER BY
      CASE WHEN cp.baseline_start > p_window_start THEN ps.captured_at END ASC NULLS LAST,
      CASE WHEN cp.baseline_start <= p_window_start AND ps.captured_at <= p_window_start THEN 0 ELSE 1 END,
      CASE WHEN cp.baseline_start <= p_window_start AND ps.captured_at <= p_window_start THEN ps.captured_at END DESC NULLS LAST,
      CASE WHEN cp.baseline_start <= p_window_start AND ps.captured_at > p_window_start THEN ps.captured_at END ASC NULLS LAST
    LIMIT 1
  ) b ON true
),
totals AS (
  SELECT
    count(*)::bigint AS players_count,
    count(*) FILTER (
      WHERE baseline_valid
        AND current_donations IS NOT NULL
        AND current_received IS NOT NULL
        AND baseline_donations IS NOT NULL
        AND baseline_received IS NOT NULL
    )::bigint AS matched_count,
    coalesce(sum(CASE WHEN baseline_valid THEN CASE WHEN current_donations >= baseline_donations THEN current_donations-baseline_donations ELSE greatest(current_donations,0) END ELSE 0 END),0)::bigint AS donated,
    coalesce(sum(CASE WHEN baseline_valid THEN CASE WHEN current_received >= baseline_received THEN current_received-baseline_received ELSE greatest(current_received,0) END ELSE 0 END),0)::bigint AS received
  FROM player_changes
)
SELECT
  t.donated,
  t.received,
  EXISTS (SELECT 1 FROM current_clan)
    AND r.roster_count > 0
    AND t.players_count = r.roster_count
    AND t.matched_count = r.roster_count,
  t.players_count,
  t.matched_count
FROM totals t
CROSS JOIN roster r;
$function$
;

CREATE OR REPLACE FUNCTION public.cod_player_rankings(p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
WITH india AS (
  SELECT CASE
    WHEN ((date_trunc('day', p_now AT TIME ZONE 'Asia/Kolkata') + time '10:30') AT TIME ZONE 'Asia/Kolkata') > p_now
    THEN ((date_trunc('day', p_now AT TIME ZONE 'Asia/Kolkata') + time '10:30') AT TIME ZONE 'Asia/Kolkata') - interval '1 day'
    ELSE ((date_trunc('day', p_now AT TIME ZONE 'Asia/Kolkata') + time '10:30') AT TIME ZONE 'Asia/Kolkata')
  END AS daily_reset
),
current_rows AS (
  SELECT cm.clan_tag,cm.player_tag,cm.player_name,cm.exp_level,cm.town_hall_level,
    cm.donations,cm.donations_received,cm.donations_at_join,cm.received_at_join,cm.joined_at,
    cm.last_seen_at AS captured_at,p_now AS current_at,c.name AS clan_name,
    c.badge_url AS clan_badge_url,c.tracking_started_at,
    greatest(i.daily_reset,c.tracking_started_at,cm.joined_at) AS period_start,i.daily_reset
  FROM public.clans c
  JOIN public.cod_current_members cm ON cm.clan_tag=c.tag
    AND cm.last_seen_at >= p_now-interval '15 minutes'
    AND cm.last_seen_at <= p_now+interval '1 minute'
  CROSS JOIN india i
  WHERE c.approved=true AND c.removed_at IS NULL AND c.tracking_started_at IS NOT NULL
),
with_baseline AS (
  SELECT p.*,
    CASE WHEN p.joined_at>greatest(p.daily_reset,p.tracking_started_at) THEN p.donations_at_join ELSE b.donations END AS baseline_donations,
    CASE WHEN p.joined_at>greatest(p.daily_reset,p.tracking_started_at) THEN p.received_at_join ELSE b.donations_received END AS baseline_received,
    CASE WHEN p.joined_at>greatest(p.daily_reset,p.tracking_started_at) THEN p.joined_at ELSE b.captured_at END AS baseline_at
  FROM current_rows p
  LEFT JOIN LATERAL (
    SELECT s.donations,s.donations_received,s.captured_at
    FROM public.player_snapshots s
    WHERE s.clan_tag=p.clan_tag AND s.player_tag=p.player_tag
      AND s.captured_at >= CASE WHEN p.period_start>p.daily_reset THEN p.period_start ELSE p.period_start-interval '15 minutes' END
      AND s.captured_at<p.current_at
      AND s.captured_at <= (CASE WHEN p.period_start>p.daily_reset THEN p.period_start ELSE p.daily_reset END)+interval '15 minutes'
    ORDER BY
      CASE WHEN p.period_start>p.daily_reset THEN s.captured_at END ASC NULLS LAST,
      CASE WHEN p.period_start<=p.daily_reset AND s.captured_at<=p.period_start THEN 0 ELSE 1 END,
      CASE WHEN p.period_start<=p.daily_reset AND s.captured_at<=p.period_start THEN s.captured_at END DESC NULLS LAST,
      CASE WHEN p.period_start<=p.daily_reset AND s.captured_at>p.period_start THEN s.captured_at END ASC NULLS LAST
    LIMIT 1
  ) b ON true
),
players AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'player_tag',player_tag,'player_name',player_name,'exp_level',coalesce(exp_level,0),
    'town_hall_level',town_hall_level,
    'donations',CASE WHEN donations>=coalesce(donations_at_join,donations) THEN donations-coalesce(donations_at_join,donations) ELSE greatest(coalesce(donations,0),0) END,
    'donations_received',CASE WHEN donations_received>=coalesce(received_at_join,donations_received) THEN donations_received-coalesce(received_at_join,donations_received) ELSE greatest(coalesce(donations_received,0),0) END,
    'daily_donated',CASE WHEN baseline_at IS NOT NULL AND current_at>baseline_at THEN CASE WHEN donations>=baseline_donations THEN donations-baseline_donations ELSE greatest(coalesce(donations,0),0) END ELSE NULL END,
    'daily_received',CASE WHEN baseline_at IS NOT NULL AND current_at>baseline_at THEN CASE WHEN donations_received>=baseline_received THEN donations_received-baseline_received ELSE greatest(coalesce(donations_received,0),0) END ELSE NULL END,
    'clan_tag',clan_tag,'clan_name',clan_name,'clan_badge_url',clan_badge_url,'captured_at',captured_at
  ) ORDER BY captured_at DESC),'[]'::jsonb) AS rows,max(captured_at) AS updated_at,count(*)::integer AS player_count
  FROM with_baseline
)
SELECT jsonb_build_object('players',rows,'player_count',player_count,'updated_at',updated_at,
  'daily_reset','10:30 AM','timezone','Asia/Kolkata') FROM players;
$function$
;
