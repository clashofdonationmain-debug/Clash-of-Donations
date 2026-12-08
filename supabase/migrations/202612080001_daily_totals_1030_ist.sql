-- Daily totals reset at 10:30 Asia/Kolkata.
-- Prefer the last pre-reset snapshot within 15 minutes; if absent, use the first
-- post-reset snapshot for that player. Never compare against an old stale snapshot.
CREATE OR REPLACE FUNCTION public.cod_daily_clan_totals(
  p_clan_tag text,p_tracking_started_at timestamptz,p_window_start timestamptz,p_recent_after timestamptz,p_first_window boolean
)
RETURNS TABLE(daily_donated bigint,daily_received bigint,complete boolean,players_count bigint,matched_count bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public'
AS $function$
WITH current_clan AS (
 SELECT 1 FROM public.clan_snapshots WHERE clan_tag=p_clan_tag AND captured_at>=p_recent_after AND captured_at<=now()+interval '1 minute' ORDER BY captured_at DESC LIMIT 1
),
current_players AS (
 SELECT DISTINCT ON(ps.player_tag) ps.player_tag,ps.donations,ps.donations_received,ps.captured_at
 FROM public.player_snapshots ps WHERE ps.clan_tag=p_clan_tag AND ps.captured_at>=p_recent_after AND ps.captured_at<=now()+interval '1 minute'
 ORDER BY ps.player_tag,ps.captured_at DESC
),
player_changes AS (
 SELECT cp.player_tag,cp.donations current_donations,cp.donations_received current_received,b.donations baseline_donations,b.donations_received baseline_received,b.captured_at baseline_at,
   (b.captured_at IS NOT NULL AND (p_first_window OR b.captured_at>=p_window_start-interval '15 minutes')) baseline_valid
 FROM current_players cp
 LEFT JOIN LATERAL (
  SELECT ps.donations,ps.donations_received,ps.captured_at
  FROM public.player_snapshots ps
  WHERE ps.clan_tag=p_clan_tag AND ps.player_tag=cp.player_tag AND ps.captured_at>=p_tracking_started_at AND ps.captured_at<cp.captured_at
    AND (p_first_window OR ps.captured_at>=p_window_start-interval '15 minutes')
  ORDER BY
   CASE WHEN p_first_window THEN ps.captured_at END ASC NULLS LAST,
   CASE WHEN NOT p_first_window AND ps.captured_at<=p_window_start THEN 0 ELSE 1 END,
   CASE WHEN NOT p_first_window AND ps.captured_at<=p_window_start THEN ps.captured_at END DESC NULLS LAST,
   CASE WHEN NOT p_first_window AND ps.captured_at>p_window_start THEN ps.captured_at END ASC NULLS LAST
  LIMIT 1
 ) b ON true
),
totals AS (
 SELECT count(*)::bigint players_count,
  count(*) FILTER(WHERE baseline_valid AND current_donations IS NOT NULL AND current_received IS NOT NULL AND baseline_donations IS NOT NULL AND baseline_received IS NOT NULL)::bigint matched_count,
  coalesce(sum(greatest(0,current_donations-baseline_donations)) FILTER(WHERE baseline_valid),0)::bigint donated,
  coalesce(sum(greatest(0,current_received-baseline_received)) FILTER(WHERE baseline_valid),0)::bigint received
 FROM player_changes
)
SELECT t.donated,t.received,EXISTS(SELECT 1 FROM current_clan) AND t.players_count>0 AND t.players_count=t.matched_count,t.players_count,t.matched_count FROM totals t;
$function$;
REVOKE ALL ON FUNCTION public.cod_daily_clan_totals(text,timestamptz,timestamptz,timestamptz,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cod_daily_clan_totals(text,timestamptz,timestamptz,timestamptz,boolean) TO service_role;
