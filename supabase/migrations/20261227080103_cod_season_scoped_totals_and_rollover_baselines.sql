-- Make Minus Donation and live totals season-scoped. At rollover, active members'
-- current counters become the new baseline. If Supercell resets the counters at
-- season boundary, the CASE expressions safely use the new lower counter.
CREATE OR REPLACE FUNCTION public.cod_departed_totals(p_clan_tags text[] DEFAULT NULL::text[])
RETURNS TABLE(clan_tag text, donated bigint, received bigint, player_count bigint)
LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$
  WITH season AS (SELECT season_start_at FROM public.cod_site_settings WHERE id=1)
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
  FROM public.cod_departed_members d CROSS JOIN season s
  WHERE (p_clan_tags IS NULL OR d.clan_tag=ANY(p_clan_tags))
    AND (s.season_start_at IS NULL OR d.left_at >= s.season_start_at)
  GROUP BY d.clan_tag;
$function$;
REVOKE ALL ON FUNCTION public.cod_departed_totals(text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cod_departed_totals(text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.cod_season_clan_totals()
RETURNS TABLE(clan_tag text, donated bigint, received bigint)
LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$
  WITH active AS (
    SELECT cm.clan_tag,
      coalesce(sum(CASE WHEN cm.donations >= coalesce(cm.donations_at_join,cm.donations)
        THEN cm.donations-coalesce(cm.donations_at_join,cm.donations) ELSE cm.donations END),0)::bigint AS donated,
      coalesce(sum(CASE WHEN cm.donations_received >= coalesce(cm.received_at_join,cm.donations_received)
        THEN cm.donations_received-coalesce(cm.received_at_join,cm.donations_received) ELSE cm.donations_received END),0)::bigint AS received
    FROM public.cod_current_members cm JOIN public.clans c ON c.tag=cm.clan_tag
    WHERE c.approved=true AND c.removed_at IS NULL AND c.tracking_started_at IS NOT NULL
      AND cm.last_seen_at >= now()-interval '15 minutes'
    GROUP BY cm.clan_tag
  ), departed AS (SELECT * FROM public.cod_departed_totals(NULL))
  SELECT c.tag,(coalesce(a.donated,0)+coalesce(d.donated,0))::bigint,
    (coalesce(a.received,0)+coalesce(d.received,0))::bigint
  FROM public.clans c LEFT JOIN active a ON a.clan_tag=c.tag LEFT JOIN departed d ON d.clan_tag=c.tag
  WHERE c.approved=true AND c.removed_at IS NULL AND c.tracking_started_at IS NOT NULL;
$function$;
REVOKE ALL ON FUNCTION public.cod_season_clan_totals() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cod_season_clan_totals() TO service_role;

CREATE OR REPLACE FUNCTION public.cod_player_rankings(p_now timestamp with time zone DEFAULT now())
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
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
    cm.donations,cm.donations_received,cm.donations_at_join,cm.received_at_join,
    cm.last_seen_at AS captured_at,p_now AS current_at,c.name AS clan_name,
    c.badge_url AS clan_badge_url,c.tracking_started_at,
    greatest(i.daily_reset,c.tracking_started_at,cm.joined_at) AS period_start,i.daily_reset
  FROM public.clans c JOIN public.cod_current_members cm ON cm.clan_tag=c.tag
    AND cm.last_seen_at >= p_now-interval '15 minutes' AND cm.last_seen_at <= p_now+interval '1 minute'
  CROSS JOIN india i
  WHERE c.approved=true AND c.removed_at IS NULL AND c.tracking_started_at IS NOT NULL
),
with_baseline AS (
  SELECT p.*,b.donations AS baseline_donations,b.donations_received AS baseline_received,b.captured_at AS baseline_at
  FROM current_rows p
  LEFT JOIN LATERAL (
    SELECT s.donations,s.donations_received,s.captured_at FROM public.player_snapshots s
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
    'donations',CASE WHEN donations>=coalesce(donations_at_join,donations) THEN donations-coalesce(donations_at_join,donations) ELSE donations END,
    'donations_received',CASE WHEN donations_received>=coalesce(received_at_join,donations_received) THEN donations_received-coalesce(received_at_join,donations_received) ELSE donations_received END,
    'daily_donated',CASE WHEN baseline_at IS NOT NULL AND current_at>baseline_at AND donations>=baseline_donations THEN donations-baseline_donations ELSE NULL END,
    'daily_received',CASE WHEN baseline_at IS NOT NULL AND current_at>baseline_at AND donations_received>=baseline_received THEN donations_received-baseline_received ELSE NULL END,
    'clan_tag',clan_tag,'clan_name',clan_name,'clan_badge_url',clan_badge_url,'captured_at',captured_at
  ) ORDER BY captured_at DESC),'[]'::jsonb) AS rows,max(captured_at) AS updated_at,count(*)::integer AS player_count
  FROM with_baseline
)
SELECT jsonb_build_object('players',rows,'player_count',player_count,'updated_at',updated_at,
  'daily_reset','10:30 AM','timezone','Asia/Kolkata') FROM players;
$function$;

CREATE OR REPLACE FUNCTION public.cod_finalize_season_rollover(
  p_current_season_key text,p_boundary timestamp with time zone,p_next_end timestamp with time zone,p_next_key text
) RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public','pg_temp'
AS $function$
DECLARE v_total integer;v_frozen integer;v_clan_rows integer;v_retention_cutoff date;
BEGIN
  IF coalesce(trim(p_current_season_key),'')='' OR p_boundary IS NULL OR p_next_end IS NULL OR p_next_key IS NULL OR p_next_end<=p_boundary THEN
    RAISE EXCEPTION 'Invalid season rollover parameters';
  END IF;
  PERFORM 1 FROM public.cod_site_settings WHERE id=1 AND season_key=p_current_season_key AND season_end_at<=now() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Season settings changed or the season has not ended'; END IF;
  SELECT count(*) INTO v_total FROM public.clans WHERE approved=true AND removed_at IS NULL AND tracking_started_at IS NOT NULL;
  SELECT count(*) INTO v_frozen FROM public.cod_season_freeze_status f JOIN public.clans c ON c.tag=f.clan_tag
    WHERE f.season_key=p_current_season_key AND f.ok=true AND c.approved=true AND c.removed_at IS NULL AND c.tracking_started_at IS NOT NULL;
  SELECT count(*) INTO v_clan_rows FROM public.cod_season_clan_latest s JOIN public.clans c ON c.tag=s.clan_tag
    WHERE s.season_key=p_current_season_key AND c.approved=true AND c.removed_at IS NULL AND c.tracking_started_at IS NOT NULL;
  IF v_total=0 OR v_frozen<>v_total OR v_clan_rows<>v_total THEN
    RAISE EXCEPTION 'Season rollover blocked: % approved clans, % successful freezes, % final clan snapshots',v_total,v_frozen,v_clan_rows;
  END IF;
  v_retention_cutoff := (to_date(regexp_replace(p_current_season_key,'^COD[-_]',''),'YYYY-MM')-interval '2 months')::date;
  DELETE FROM public.cod_season_player_latest WHERE season_key ~ '^COD[-_][0-9]{4}-[0-9]{2}$'
    AND to_date(regexp_replace(season_key,'^COD[-_]',''),'YYYY-MM')<v_retention_cutoff;
  DELETE FROM public.cod_season_clan_latest WHERE season_key ~ '^COD[-_][0-9]{4}-[0-9]{2}$'
    AND to_date(regexp_replace(season_key,'^COD[-_]',''),'YYYY-MM')<v_retention_cutoff;
  DELETE FROM public.cod_season_freeze_status WHERE season_key ~ '^COD[-_][0-9]{4}-[0-9]{2}$'
    AND to_date(regexp_replace(season_key,'^COD[-_]',''),'YYYY-MM')<v_retention_cutoff;
  -- Snapshot current counters as each active member's new-season baseline.
  -- If Supercell resets counters, season-total calculations safely use the new lower counter.
  UPDATE public.cod_current_members SET donations_at_join=donations,received_at_join=donations_received
   WHERE clan_tag IN (SELECT tag FROM public.clans WHERE approved=true AND removed_at IS NULL AND tracking_started_at IS NOT NULL);
  UPDATE public.cod_site_settings SET season_start_at=p_boundary,season_end_at=p_next_end,season_key=p_next_key,updated_at=now()
   WHERE id=1 AND season_key=p_current_season_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'Season settings update failed; transaction rolled back'; END IF;
  RETURN jsonb_build_object('ok',true,'completed_season',p_current_season_key,'next_season',p_next_key,
    'approved_clans',v_total,'final_clan_snapshots',v_clan_rows,'retention_months',3,'season_baselines_reset',true);
END;
$function$;
REVOKE ALL ON FUNCTION public.cod_finalize_season_rollover(text,timestamptz,timestamptz,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cod_finalize_season_rollover(text,timestamptz,timestamptz,text) TO service_role;
