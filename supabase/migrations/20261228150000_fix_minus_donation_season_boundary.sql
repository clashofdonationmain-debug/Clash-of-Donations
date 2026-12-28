-- Minus Donation must include departures from the actual season start.
-- season_rollover_at may be recorded later than the configured season boundary
-- while roster freeze/sync completes; using greatest(start, rollover) drops
-- valid departures that happened between those timestamps.
CREATE OR REPLACE FUNCTION public.cod_departed_totals(p_clan_tags text[] DEFAULT NULL::text[])
RETURNS TABLE(clan_tag text, donated bigint, received bigint, player_count bigint)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
 WITH season AS (
  SELECT coalesce(season_start_at, season_rollover_at) effective_start
  FROM public.cod_site_settings WHERE id=1
 )
 SELECT d.clan_tag,
  coalesce(sum(CASE WHEN d.donations_at_join IS NULL THEN 0
   WHEN d.donations_at_leave>=d.donations_at_join THEN d.donations_at_leave-d.donations_at_join
   ELSE d.donations_at_leave END),0)::bigint donated,
  coalesce(sum(CASE WHEN d.received_at_join IS NULL THEN 0
   WHEN d.received_at_leave>=d.received_at_join THEN d.received_at_leave-d.received_at_join
   ELSE d.received_at_leave END),0)::bigint received,
  count(*) FILTER(WHERE d.donations_at_join IS NOT NULL AND
   CASE WHEN d.donations_at_leave>=d.donations_at_join THEN d.donations_at_leave-d.donations_at_join
   ELSE d.donations_at_leave END>0)::bigint player_count
 FROM public.cod_departed_members d CROSS JOIN season s
 WHERE (p_clan_tags IS NULL OR d.clan_tag=ANY(p_clan_tags))
  AND (s.effective_start IS NULL OR d.left_at>=s.effective_start)
 GROUP BY d.clan_tag;
$function$;
