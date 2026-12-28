-- Keep the first daily/hourly window of a new COD season aligned with
-- the season baselines recorded by cod_finalize_season_rollover.
-- Later daily resets continue to use player snapshots.
CREATE OR REPLACE FUNCTION public.cod_daily_clan_totals(
 p_clan_tag text,p_tracking_started_at timestamptz,p_window_start timestamptz,
 p_recent_after timestamptz,p_first_window boolean
)
RETURNS TABLE(daily_donated bigint,daily_received bigint,complete boolean,players_count bigint,matched_count bigint)
LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$
WITH season_settings AS (SELECT season_start_at FROM public.cod_site_settings WHERE id=1),
current_clan AS (
 SELECT 1 FROM public.clan_snapshots WHERE clan_tag=p_clan_tag
  AND captured_at>=p_recent_after AND captured_at<=now()+interval '1 minute' LIMIT 1
),
roster AS (
 SELECT count(*)::bigint roster_count FROM public.cod_current_members cm
 WHERE cm.clan_tag=p_clan_tag AND cm.last_seen_at>=p_recent_after
  AND cm.last_seen_at<=now()+interval '1 minute'
),
current_players AS (
 SELECT cm.player_tag,cm.donations,cm.donations_received,cm.donations_at_join,
  cm.received_at_join,cm.joined_at,now() current_at,
  greatest(p_tracking_started_at,p_window_start,cm.joined_at) baseline_start,s.season_start_at
 FROM public.cod_current_members cm CROSS JOIN season_settings s
 WHERE cm.clan_tag=p_clan_tag AND cm.last_seen_at>=p_recent_after
  AND cm.last_seen_at<=now()+interval '1 minute'
),
player_changes AS (
 SELECT cp.player_tag,cp.donations current_donations,cp.donations_received current_received,
  CASE WHEN cp.joined_at>greatest(p_tracking_started_at,p_window_start)
     OR p_window_start=cp.season_start_at THEN cp.donations_at_join ELSE b.donations END baseline_donations,
  CASE WHEN cp.joined_at>greatest(p_tracking_started_at,p_window_start)
     OR p_window_start=cp.season_start_at THEN cp.received_at_join ELSE b.donations_received END baseline_received,
  CASE WHEN cp.joined_at>greatest(p_tracking_started_at,p_window_start)
     OR p_window_start=cp.season_start_at
    THEN cp.donations_at_join IS NOT NULL AND cp.received_at_join IS NOT NULL
    ELSE b.captured_at IS NOT NULL END baseline_valid
 FROM current_players cp
 LEFT JOIN LATERAL (
  SELECT ps.donations,ps.donations_received,ps.captured_at
  FROM public.player_snapshots ps
  WHERE cp.season_start_at IS DISTINCT FROM p_window_start
   AND ps.clan_tag=p_clan_tag AND ps.player_tag=cp.player_tag
   AND ps.captured_at>=CASE WHEN cp.baseline_start>p_window_start THEN cp.baseline_start
     ELSE greatest(p_tracking_started_at,p_window_start)-interval '15 minutes' END
   AND ps.captured_at<cp.current_at
   AND ps.captured_at<=(CASE WHEN cp.baseline_start>p_window_start THEN cp.baseline_start ELSE p_window_start END)+interval '15 minutes'
  ORDER BY CASE WHEN cp.baseline_start>p_window_start THEN ps.captured_at END ASC NULLS LAST,
   CASE WHEN cp.baseline_start<=p_window_start AND ps.captured_at<=p_window_start THEN 0 ELSE 1 END,
   CASE WHEN cp.baseline_start<=p_window_start AND ps.captured_at<=p_window_start THEN ps.captured_at END DESC NULLS LAST,
   CASE WHEN cp.baseline_start<=p_window_start AND ps.captured_at>p_window_start THEN ps.captured_at END ASC NULLS LAST
  LIMIT 1
 ) b ON true
),
totals AS (
 SELECT count(*)::bigint players_count,
  count(*) FILTER(WHERE baseline_valid AND current_donations IS NOT NULL AND current_received IS NOT NULL
   AND baseline_donations IS NOT NULL AND baseline_received IS NOT NULL)::bigint matched_count,
  coalesce(sum(CASE WHEN baseline_valid THEN CASE WHEN current_donations>=baseline_donations
   THEN current_donations-baseline_donations ELSE greatest(current_donations,0) END ELSE 0 END),0)::bigint donated,
  coalesce(sum(CASE WHEN baseline_valid THEN CASE WHEN current_received>=baseline_received
   THEN current_received-baseline_received ELSE greatest(current_received,0) END ELSE 0 END),0)::bigint received
 FROM player_changes
)
SELECT t.donated,t.received,EXISTS(SELECT 1 FROM current_clan) AND r.roster_count>0
 AND t.players_count=r.roster_count AND t.matched_count=r.roster_count,t.players_count,t.matched_count
FROM totals t CROSS JOIN roster r;
$function$;

-- On the first daily reset that coincides with the season boundary, use the
-- season baseline rather than a pre-boundary snapshot. Later days use snapshots.
-- The same rule feeds the player's daily rankings.
CREATE OR REPLACE FUNCTION public.cod_player_rankings(p_now timestamptz DEFAULT now())
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$
WITH india AS (
 SELECT CASE
  WHEN ((date_trunc('day',p_now AT TIME ZONE 'Asia/Kolkata')+time '10:30') AT TIME ZONE 'Asia/Kolkata')>p_now
  THEN ((date_trunc('day',p_now AT TIME ZONE 'Asia/Kolkata')+time '10:30') AT TIME ZONE 'Asia/Kolkata')-interval '1 day'
  ELSE ((date_trunc('day',p_now AT TIME ZONE 'Asia/Kolkata')+time '10:30') AT TIME ZONE 'Asia/Kolkata')
 END daily_reset,(SELECT season_start_at FROM public.cod_site_settings WHERE id=1) season_start_at
),
current_rows AS (
 SELECT cm.clan_tag,cm.player_tag,cm.player_name,cm.exp_level,cm.town_hall_level,cm.donations,cm.donations_received,
  cm.donations_at_join,cm.received_at_join,cm.joined_at,cm.last_seen_at captured_at,p_now current_at,
  c.name clan_name,c.badge_url clan_badge_url,c.tracking_started_at,
  greatest(i.daily_reset,c.tracking_started_at,cm.joined_at) period_start,i.daily_reset,i.season_start_at
 FROM public.clans c JOIN public.cod_current_members cm ON cm.clan_tag=c.tag
  AND cm.last_seen_at>=p_now-interval '15 minutes' AND cm.last_seen_at<=p_now+interval '1 minute'
 CROSS JOIN india i
 WHERE c.approved=true AND c.removed_at IS NULL AND c.tracking_started_at IS NOT NULL
),
with_baseline AS (
 SELECT p.*,
  CASE WHEN p.daily_reset=p.season_start_at OR p.joined_at>greatest(p.daily_reset,p.tracking_started_at)
   THEN p.donations_at_join ELSE b.donations END baseline_donations,
  CASE WHEN p.daily_reset=p.season_start_at OR p.joined_at>greatest(p.daily_reset,p.tracking_started_at)
   THEN p.received_at_join ELSE b.donations_received END baseline_received,
  CASE WHEN p.daily_reset=p.season_start_at THEN p.daily_reset
   WHEN p.joined_at>greatest(p.daily_reset,p.tracking_started_at) THEN p.joined_at ELSE b.captured_at END baseline_at
 FROM current_rows p
 LEFT JOIN LATERAL (
  SELECT s.donations,s.donations_received,s.captured_at FROM public.player_snapshots s
  WHERE p.daily_reset IS DISTINCT FROM p.season_start_at
   AND s.clan_tag=p.clan_tag AND s.player_tag=p.player_tag
   AND s.captured_at>=CASE WHEN p.period_start>p.daily_reset THEN p.period_start ELSE p.period_start-interval '15 minutes' END
   AND s.captured_at<p.current_at
   AND s.captured_at<=(CASE WHEN p.period_start>p.daily_reset THEN p.period_start ELSE p.daily_reset END)+interval '15 minutes'
  ORDER BY CASE WHEN p.period_start>p.daily_reset THEN s.captured_at END ASC NULLS LAST,
   CASE WHEN p.period_start<=p.daily_reset AND s.captured_at<=p.period_start THEN 0 ELSE 1 END,
   CASE WHEN p.period_start<=p.daily_reset AND s.captured_at<=p.period_start THEN s.captured_at END DESC NULLS LAST,
   CASE WHEN p.period_start<=p.daily_reset AND s.captured_at>p.period_start THEN s.captured_at END ASC NULLS LAST
  LIMIT 1
 ) b ON true
),
players AS (
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'player_tag',player_tag,'player_name',player_name,'exp_level',coalesce(exp_level,0),'town_hall_level',town_hall_level,
  'donations',CASE WHEN donations_at_join IS NULL THEN NULL WHEN donations>=donations_at_join THEN donations-donations_at_join ELSE greatest(coalesce(donations,0),0) END,
  'donations_received',CASE WHEN received_at_join IS NULL THEN NULL WHEN donations_received>=received_at_join THEN donations_received-received_at_join ELSE greatest(coalesce(donations_received,0),0) END,
  'current_donations',greatest(coalesce(donations,0),0),'current_donations_received',greatest(coalesce(donations_received,0),0),
  'daily_donated',CASE WHEN baseline_at IS NOT NULL AND current_at>baseline_at THEN CASE WHEN donations>=baseline_donations THEN donations-baseline_donations ELSE greatest(coalesce(donations,0),0) END ELSE NULL END,
  'daily_received',CASE WHEN baseline_at IS NOT NULL AND current_at>baseline_at THEN CASE WHEN donations_received>=baseline_received THEN donations_received-baseline_received ELSE greatest(coalesce(donations_received,0),0) END ELSE NULL END,
  'clan_tag',clan_tag,'clan_name',clan_name,'clan_badge_url',clan_badge_url,'captured_at',captured_at
 ) ORDER BY captured_at DESC),'[]'::jsonb) rows,max(captured_at) updated_at,count(*)::integer player_count
 FROM with_baseline
)
SELECT jsonb_build_object('players',rows,'player_count',player_count,'updated_at',updated_at,'daily_reset','10:30 AM','timezone','Asia/Kolkata') FROM players;
$function$;

-- Return season baselines as the prior-hour/prior-day row only when the reset
-- timestamp exactly matches the new COD season boundary.
CREATE OR REPLACE FUNCTION public.cod_clan_detail_snapshots(
 p_clan_tag text,p_now timestamptz,p_hourly_start timestamptz,p_daily_start timestamptz,p_tracking_start timestamptz
)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$
WITH settings AS (SELECT season_start_at FROM public.cod_site_settings WHERE id=1),
active_members AS (
 SELECT cm.player_tag,coalesce(cm.joined_at,p_tracking_start) joined_at,cm.donations_at_join,cm.received_at_join,s.season_start_at
 FROM public.cod_current_members cm CROSS JOIN settings s WHERE cm.clan_tag=p_clan_tag
),
per_player AS (
 SELECT am.player_tag,c.data current_row,h.data hour_before_row,d.data day_before_row,ha.data hour_after_row,da.data day_after_row
 FROM active_members am
 LEFT JOIN LATERAL (
  SELECT jsonb_build_object('player_tag',ps.player_tag,'player_name',ps.player_name,'exp_level',ps.exp_level,'donations',ps.donations,'donations_received',ps.donations_received,'captured_at',ps.captured_at) data
  FROM public.player_snapshots ps WHERE ps.clan_tag=p_clan_tag AND ps.player_tag=am.player_tag
   AND ps.captured_at<=p_now AND ps.captured_at>=p_now-interval '15 minutes' ORDER BY ps.captured_at DESC LIMIT 1
 ) c ON true
 LEFT JOIN LATERAL (
  SELECT data FROM (
   SELECT jsonb_build_object('player_tag',am.player_tag,'donations',am.donations_at_join,'donations_received',am.received_at_join,'captured_at',p_hourly_start) data,p_hourly_start sort_at
   WHERE p_hourly_start=am.season_start_at AND am.donations_at_join IS NOT NULL AND am.received_at_join IS NOT NULL
   UNION ALL
   SELECT jsonb_build_object('player_tag',ps.player_tag,'donations',ps.donations,'donations_received',ps.donations_received,'captured_at',ps.captured_at) data,ps.captured_at sort_at
   FROM public.player_snapshots ps WHERE p_hourly_start IS DISTINCT FROM am.season_start_at
    AND ps.clan_tag=p_clan_tag AND ps.player_tag=am.player_tag AND am.joined_at<=p_hourly_start
    AND ps.captured_at>=p_tracking_start AND ps.captured_at<=p_hourly_start
  ) q ORDER BY sort_at DESC LIMIT 1
 ) h ON true
 LEFT JOIN LATERAL (
  SELECT data FROM (
   SELECT jsonb_build_object('player_tag',am.player_tag,'donations',am.donations_at_join,'donations_received',am.received_at_join,'captured_at',p_daily_start) data,p_daily_start sort_at
   WHERE p_daily_start=am.season_start_at AND am.donations_at_join IS NOT NULL AND am.received_at_join IS NOT NULL
   UNION ALL
   SELECT jsonb_build_object('player_tag',ps.player_tag,'donations',ps.donations,'donations_received',ps.donations_received,'captured_at',ps.captured_at) data,ps.captured_at sort_at
   FROM public.player_snapshots ps WHERE p_daily_start IS DISTINCT FROM am.season_start_at
    AND ps.clan_tag=p_clan_tag AND ps.player_tag=am.player_tag AND am.joined_at<=p_daily_start
    AND ps.captured_at>=p_tracking_start AND ps.captured_at<=p_daily_start
  ) q ORDER BY sort_at DESC LIMIT 1
 ) d ON true
 LEFT JOIN LATERAL (
  SELECT jsonb_build_object('player_tag',ps.player_tag,'donations',ps.donations,'donations_received',ps.donations_received,'captured_at',ps.captured_at) data
  FROM public.player_snapshots ps WHERE ps.clan_tag=p_clan_tag AND ps.player_tag=am.player_tag
   AND ps.captured_at>=greatest(p_hourly_start,am.joined_at,p_tracking_start) AND ps.captured_at<=p_now
  ORDER BY ps.captured_at ASC LIMIT 1
 ) ha ON true
 LEFT JOIN LATERAL (
  SELECT jsonb_build_object('player_tag',ps.player_tag,'donations',ps.donations,'donations_received',ps.donations_received,'captured_at',ps.captured_at) data
  FROM public.player_snapshots ps WHERE ps.clan_tag=p_clan_tag AND ps.player_tag=am.player_tag
   AND ps.captured_at>=greatest(p_daily_start,am.joined_at,p_tracking_start) AND ps.captured_at<=p_now
  ORDER BY ps.captured_at ASC LIMIT 1
 ) da ON true
)
SELECT jsonb_build_object(
 'current',coalesce((SELECT jsonb_agg(current_row) FROM per_player WHERE current_row IS NOT NULL),'[]'::jsonb),
 'hour_before',coalesce((SELECT jsonb_agg(hour_before_row) FROM per_player WHERE hour_before_row IS NOT NULL),'[]'::jsonb),
 'day_before',coalesce((SELECT jsonb_agg(day_before_row) FROM per_player WHERE day_before_row IS NOT NULL),'[]'::jsonb),
 'hour_after',coalesce((SELECT jsonb_agg(hour_after_row) FROM per_player WHERE hour_after_row IS NOT NULL),'[]'::jsonb),
 'day_after',coalesce((SELECT jsonb_agg(day_after_row) FROM per_player WHERE day_after_row IS NOT NULL),'[]'::jsonb)
);
$function$;
