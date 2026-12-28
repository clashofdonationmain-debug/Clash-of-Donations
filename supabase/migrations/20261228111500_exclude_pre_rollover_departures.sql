-- Do not attribute departures archived before the rollover transaction
-- committed to the newly opened season.
CREATE OR REPLACE FUNCTION public.cod_season_clan_totals()
RETURNS TABLE(clan_tag text, donated bigint, received bigint)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  WITH active AS (
    SELECT cm.clan_tag,
      COALESCE(SUM(CASE WHEN cm.donations_at_join IS NULL THEN 0
        WHEN cm.donations >= cm.donations_at_join THEN cm.donations - cm.donations_at_join
        ELSE cm.donations END), 0)::bigint AS donated,
      COALESCE(SUM(CASE WHEN cm.received_at_join IS NULL THEN 0
        WHEN cm.donations_received >= cm.received_at_join THEN cm.donations_received - cm.received_at_join
        ELSE cm.donations_received END), 0)::bigint AS received
    FROM public.cod_current_members cm
    WHERE cm.last_seen_at >= now() - interval '15 minutes'
      AND cm.last_seen_at <= now() + interval '1 minute'
    GROUP BY cm.clan_tag
  ),
  departed AS (
    SELECT d.clan_tag,
      COALESCE(SUM(CASE WHEN d.donations_at_join IS NULL THEN 0
        WHEN d.donations_at_leave >= d.donations_at_join THEN d.donations_at_leave - d.donations_at_join
        ELSE d.donations_at_leave END), 0)::bigint AS donated,
      COALESCE(SUM(CASE WHEN d.received_at_join IS NULL THEN 0
        WHEN d.received_at_leave >= d.received_at_join THEN d.received_at_leave - d.received_at_join
        ELSE d.received_at_leave END), 0)::bigint AS received
    FROM public.cod_departed_members d
    CROSS JOIN (SELECT season_start_at, updated_at FROM public.cod_site_settings WHERE id = 1) s
    WHERE s.season_start_at IS NOT NULL
      AND d.left_at >= GREATEST(s.season_start_at, s.updated_at)
    GROUP BY d.clan_tag
  )
  SELECT c.tag,
    (COALESCE(a.donated, 0) + COALESCE(d.donated, 0))::bigint,
    (COALESCE(a.received, 0) + COALESCE(d.received, 0))::bigint
  FROM public.clans c
  LEFT JOIN active a ON a.clan_tag = c.tag
  LEFT JOIN departed d ON d.clan_tag = c.tag
  WHERE c.approved = true AND c.removed_at IS NULL AND c.tracking_started_at IS NOT NULL;
$function$;
