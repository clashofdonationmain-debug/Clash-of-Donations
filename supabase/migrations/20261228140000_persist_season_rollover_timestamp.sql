-- Keep a dedicated rollover timestamp; settings.updated_at can also change
-- for unrelated admin edits and must not be used as a season boundary.
ALTER TABLE public.cod_site_settings
 ADD COLUMN IF NOT EXISTS season_rollover_at timestamptz;

UPDATE public.cod_site_settings
 SET season_rollover_at=coalesce(season_rollover_at,updated_at)
 WHERE id=1;

CREATE OR REPLACE FUNCTION public.cod_finalize_season_rollover(
 p_current_season_key text,p_boundary timestamptz,p_next_end timestamptz,p_next_key text
)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public','pg_temp'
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
 UPDATE public.cod_current_members SET donations_at_join=donations,received_at_join=donations_received
  WHERE clan_tag IN (SELECT tag FROM public.clans WHERE approved=true AND removed_at IS NULL AND tracking_started_at IS NOT NULL);
 UPDATE public.cod_site_settings SET season_start_at=p_boundary,season_end_at=p_next_end,
  season_key=p_next_key,season_rollover_at=now(),updated_at=now()
  WHERE id=1 AND season_key=p_current_season_key;
 IF NOT FOUND THEN RAISE EXCEPTION 'Season settings update failed; transaction rolled back'; END IF;
 RETURN jsonb_build_object('ok',true,'completed_season',p_current_season_key,'next_season',p_next_key,
  'approved_clans',v_total,'final_clan_snapshots',v_clan_rows,'retention_months',3,
  'season_baselines_reset',true,'season_rollover_at',now());
END;
$function$;

CREATE OR REPLACE FUNCTION public.cod_departed_totals(p_clan_tags text[] DEFAULT NULL::text[])
RETURNS TABLE(clan_tag text,donated bigint,received bigint,player_count bigint)
LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$
 WITH season AS (SELECT greatest(season_start_at,season_rollover_at) effective_start FROM public.cod_site_settings WHERE id=1)
 SELECT d.clan_tag,
  coalesce(sum(CASE WHEN d.donations_at_join IS NULL THEN 0 WHEN d.donations_at_leave>=d.donations_at_join
   THEN d.donations_at_leave-d.donations_at_join ELSE d.donations_at_leave END),0)::bigint donated,
  coalesce(sum(CASE WHEN d.received_at_join IS NULL THEN 0 WHEN d.received_at_leave>=d.received_at_join
   THEN d.received_at_leave-d.received_at_join ELSE d.received_at_leave END),0)::bigint received,
  count(*) FILTER(WHERE d.donations_at_join IS NOT NULL AND CASE WHEN d.donations_at_leave>=d.donations_at_join
   THEN d.donations_at_leave-d.donations_at_join ELSE d.donations_at_leave END>0)::bigint player_count
 FROM public.cod_departed_members d CROSS JOIN season s
 WHERE (p_clan_tags IS NULL OR d.clan_tag=ANY(p_clan_tags))
  AND (s.effective_start IS NULL OR d.left_at>=s.effective_start)
 GROUP BY d.clan_tag;
$function$;
