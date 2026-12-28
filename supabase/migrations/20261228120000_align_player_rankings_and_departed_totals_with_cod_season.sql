-- Make player leaderboards use COD tracking/season deltas, not raw Supercell counters.
-- Also exclude pre-rollover departures from the current season's Minus Donation.
CREATE OR REPLACE FUNCTION public.cod_player_rankings(p_now timestamptz DEFAULT now())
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
    'donations',CASE WHEN donations_at_join IS NULL THEN NULL WHEN donations>=donations_at_join THEN donations-donations_at_join ELSE greatest(coalesce(donations,0),0) END,
    'donations_received',CASE WHEN received_at_join IS NULL THEN NULL WHEN donations_received>=received_at_join THEN donations_received-received_at_join ELSE greatest(coalesce(donations_received,0),0) END,
    'current_donations',greatest(coalesce(donations,0),0),
    'current_donations_received',greatest(coalesce(donations_received,0),0),
    'daily_donated',CASE WHEN baseline_at IS NOT NULL AND current_at>baseline_at THEN CASE WHEN donations>=baseline_donations THEN donations-baseline_donations ELSE greatest(coalesce(donations,0),0) END ELSE NULL END,
    'daily_received',CASE WHEN baseline_at IS NOT NULL AND current_at>baseline_at THEN CASE WHEN donations_received>=baseline_received THEN donations_received-baseline_received ELSE greatest(coalesce(donations_received,0),0) END ELSE NULL END,
    'clan_tag',clan_tag,'clan_name',clan_name,'clan_badge_url',clan_badge_url,'captured_at',captured_at
  ) ORDER BY captured_at DESC),'[]'::jsonb) AS rows,max(captured_at) AS updated_at,count(*)::integer AS player_count
  FROM with_baseline
)
SELECT jsonb_build_object('players',rows,'player_count',player_count,'updated_at',updated_at,
  'daily_reset','10:30 AM','timezone','Asia/Kolkata') FROM players;
$function$;

CREATE OR REPLACE FUNCTION public.cod_departed_totals(p_clan_tags text[] DEFAULT NULL::text[])
RETURNS TABLE(clan_tag text, donated bigint, received bigint, player_count bigint)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  WITH season AS (
    SELECT greatest(season_start_at,updated_at) AS effective_start
    FROM public.cod_site_settings WHERE id=1
  )
  SELECT d.clan_tag,
    coalesce(sum(CASE WHEN d.donations_at_join IS NULL THEN 0
      WHEN d.donations_at_leave >= d.donations_at_join THEN d.donations_at_leave-d.donations_at_join
      ELSE d.donations_at_leave END),0)::bigint AS donated,
    coalesce(sum(CASE WHEN d.received_at_join IS NULL THEN 0
      WHEN d.received_at_leave >= d.received_at_join THEN d.received_at_leave-d.received_at_join
      ELSE d.received_at_leave END),0)::bigint AS received,
    count(*) FILTER (WHERE d.donations_at_join IS NOT NULL AND
      CASE WHEN d.donations_at_leave >= d.donations_at_join THEN d.donations_at_leave-d.donations_at_join
      ELSE d.donations_at_leave END > 0)::bigint AS player_count
  FROM public.cod_departed_members d
  CROSS JOIN season s
  WHERE (p_clan_tags IS NULL OR d.clan_tag=ANY(p_clan_tags))
    AND (s.effective_start IS NULL OR d.left_at >= s.effective_start)
  GROUP BY d.clan_tag;
$function$;
