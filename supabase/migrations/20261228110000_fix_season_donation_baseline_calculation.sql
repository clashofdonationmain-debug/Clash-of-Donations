-- Prevent pre-COD donation counters from entering a clan's COD season total.
-- The first successful observation of a player is their baseline, including
-- the first sync immediately after clan approval.
CREATE OR REPLACE FUNCTION public.cod_season_clan_totals()
RETURNS TABLE(clan_tag text, donated bigint, received bigint)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  WITH active AS (
    SELECT cm.clan_tag,
      COALESCE(SUM(CASE
        WHEN cm.donations_at_join IS NULL THEN 0
        WHEN cm.donations >= cm.donations_at_join THEN cm.donations - cm.donations_at_join
        ELSE cm.donations
      END), 0)::bigint AS donated,
      COALESCE(SUM(CASE
        WHEN cm.received_at_join IS NULL THEN 0
        WHEN cm.donations_received >= cm.received_at_join THEN cm.donations_received - cm.received_at_join
        ELSE cm.donations_received
      END), 0)::bigint AS received
    FROM public.cod_current_members cm
    WHERE cm.last_seen_at >= now() - interval '15 minutes'
      AND cm.last_seen_at <= now() + interval '1 minute'
    GROUP BY cm.clan_tag
  ),
  departed AS (
    SELECT d.clan_tag,
      COALESCE(SUM(CASE
        WHEN d.donations_at_join IS NULL THEN 0
        WHEN d.donations_at_leave >= d.donations_at_join THEN d.donations_at_leave - d.donations_at_join
        ELSE d.donations_at_leave
      END), 0)::bigint AS donated,
      COALESCE(SUM(CASE
        WHEN d.received_at_join IS NULL THEN 0
        WHEN d.received_at_leave >= d.received_at_join THEN d.received_at_leave - d.received_at_join
        ELSE d.received_at_leave
      END), 0)::bigint AS received
    FROM public.cod_departed_members d
    CROSS JOIN (SELECT season_start_at FROM public.cod_site_settings WHERE id = 1) s
    WHERE s.season_start_at IS NOT NULL AND d.left_at >= s.season_start_at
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

-- Safely patch the existing ingestion function without duplicating its body.
DO $block$
DECLARE
  v_definition text;
  v_old_donated text := 'coalesce(cm.donations_at_join,case when cm.player_tag is null and v_now<=coalesce((select c.tracking_started_at from public.clans c where c.tag=p_clan_tag),v_now)+interval ''10 minutes'' then 0 else greatest(0,coalesce(x.donations,0)) end)';
  v_old_received text := 'coalesce(cm.received_at_join,case when cm.player_tag is null and v_now<=coalesce((select c.tracking_started_at from public.clans c where c.tag=p_clan_tag),v_now)+interval ''10 minutes'' then 0 else greatest(0,coalesce(x.donations_received,0)) end)';
  v_new_donated text := 'coalesce(cm.donations_at_join,case when cm.player_tag is null then greatest(0,coalesce(x.donations,0)) else greatest(0,coalesce(cm.donations,x.donations,0)) end)';
  v_new_received text := 'coalesce(cm.received_at_join,case when cm.player_tag is null then greatest(0,coalesce(x.donations_received,0)) else greatest(0,coalesce(cm.donations_received,x.donations_received,0)) end)';
BEGIN
  SELECT pg_get_functiondef('public.cod_sync_ingest(text,text,jsonb,bigint,bigint,integer,jsonb,boolean)'::regprocedure)
  INTO v_definition;
  IF position(v_old_donated IN v_definition) = 0 OR position(v_old_received IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected COD baseline expressions not found; refusing unsafe patch.';
  END IF;
  v_definition := replace(v_definition, v_old_donated, v_new_donated);
  v_definition := replace(v_definition, v_old_received, v_new_received);
  EXECUTE v_definition;
END
$block$;
