-- Keep the active Clan Leaderboard aligned with current-player rankings.
-- Departed players remain available only in the separate Minus Donation totals.
CREATE OR REPLACE FUNCTION public.cod_season_clan_totals()
RETURNS TABLE(clan_tag text, donated bigint, received bigint)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  SELECT c.tag,
    COALESCE(SUM(CASE
      WHEN cm.donations_at_join IS NULL THEN 0
      WHEN cm.donations >= cm.donations_at_join THEN cm.donations - cm.donations_at_join
      ELSE GREATEST(cm.donations,0)
    END),0)::bigint AS donated,
    COALESCE(SUM(CASE
      WHEN cm.received_at_join IS NULL THEN 0
      WHEN cm.donations_received >= cm.received_at_join THEN cm.donations_received - cm.received_at_join
      ELSE GREATEST(cm.donations_received,0)
    END),0)::bigint AS received
  FROM public.clans c
  LEFT JOIN public.cod_current_members cm
    ON cm.clan_tag=c.tag
   AND cm.last_seen_at >= now()-interval '15 minutes'
   AND cm.last_seen_at <= now()+interval '1 minute'
  WHERE c.approved=true AND c.removed_at IS NULL AND c.tracking_started_at IS NOT NULL
  GROUP BY c.tag;
$function$;
