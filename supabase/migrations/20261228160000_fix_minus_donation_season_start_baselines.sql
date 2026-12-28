-- Calculate departed donations from the season-start snapshot when a member's
-- join baseline was reset to zero at the season rollover.
CREATE OR REPLACE FUNCTION public.cod_departed_player_rows(p_clan_tag text)
RETURNS TABLE(player_tag text, player_name text, donations bigint, received bigint, left_at timestamptz)
LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$
 WITH season AS (
   SELECT coalesce(season_start_at, season_rollover_at) AS start_at
   FROM public.cod_site_settings WHERE id=1
 ), events AS (
   SELECT d.*, row_number() OVER (PARTITION BY d.clan_tag,d.player_tag ORDER BY d.left_at,d.id) AS event_no,
     pre.donations AS pre_season_donations, pre.donations_received AS pre_season_received
   FROM public.cod_departed_members d CROSS JOIN season s
   LEFT JOIN LATERAL (
     SELECT ps.donations, ps.donations_received FROM public.player_snapshots ps
     WHERE ps.clan_tag=d.clan_tag AND ps.player_tag=d.player_tag AND ps.captured_at<=s.start_at
     ORDER BY ps.captured_at DESC LIMIT 1
   ) pre ON true
   WHERE d.clan_tag=p_clan_tag AND (s.start_at IS NULL OR d.left_at>=s.start_at)
 ), calculated AS (
   SELECT e.*,
     CASE WHEN e.event_no=1 AND coalesce(e.donations_at_join,0)=0 AND coalesce(e.pre_season_donations,0)>0
          THEN e.pre_season_donations ELSE e.donations_at_join END AS effective_donations_baseline,
     CASE WHEN e.event_no=1 AND coalesce(e.received_at_join,0)=0 AND coalesce(e.pre_season_received,0)>0
          THEN e.pre_season_received ELSE e.received_at_join END AS effective_received_baseline
   FROM events e
 )
 SELECT c.player_tag,c.player_name,
   CASE WHEN c.donations_at_leave IS NULL OR c.effective_donations_baseline IS NULL THEN 0
        WHEN c.donations_at_leave>=c.effective_donations_baseline THEN c.donations_at_leave-c.effective_donations_baseline
        ELSE c.donations_at_leave END::bigint,
   CASE WHEN c.received_at_leave IS NULL OR c.effective_received_baseline IS NULL THEN 0
        WHEN c.received_at_leave>=c.effective_received_baseline THEN c.received_at_leave-c.effective_received_baseline
        ELSE c.received_at_leave END::bigint,
   c.left_at
 FROM calculated c
 WHERE c.donations_at_join IS NOT NULL AND
   (CASE WHEN c.donations_at_leave>=c.effective_donations_baseline
         THEN c.donations_at_leave-c.effective_donations_baseline ELSE c.donations_at_leave END)>0;
$function$;

CREATE OR REPLACE FUNCTION public.cod_departed_totals(p_clan_tags text[] DEFAULT NULL::text[])
RETURNS TABLE(clan_tag text, donated bigint, received bigint, player_count bigint)
LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$
 WITH season AS (
   SELECT coalesce(season_start_at, season_rollover_at) AS start_at FROM public.cod_site_settings WHERE id=1
 ), events AS (
   SELECT d.*, row_number() OVER (PARTITION BY d.clan_tag,d.player_tag ORDER BY d.left_at,d.id) AS event_no,
     pre.donations AS pre_season_donations, pre.donations_received AS pre_season_received
   FROM public.cod_departed_members d CROSS JOIN season s
   LEFT JOIN LATERAL (
     SELECT ps.donations, ps.donations_received FROM public.player_snapshots ps
     WHERE ps.clan_tag=d.clan_tag AND ps.player_tag=d.player_tag AND ps.captured_at<=s.start_at
     ORDER BY ps.captured_at DESC LIMIT 1
   ) pre ON true
   WHERE (p_clan_tags IS NULL OR d.clan_tag=ANY(p_clan_tags))
     AND (s.start_at IS NULL OR d.left_at>=s.start_at)
 ), calculated AS (
   SELECT e.*,
     CASE WHEN e.event_no=1 AND coalesce(e.donations_at_join,0)=0 AND coalesce(e.pre_season_donations,0)>0
          THEN e.pre_season_donations ELSE e.donations_at_join END AS effective_donations_baseline,
     CASE WHEN e.event_no=1 AND coalesce(e.received_at_join,0)=0 AND coalesce(e.pre_season_received,0)>0
          THEN e.pre_season_received ELSE e.received_at_join END AS effective_received_baseline
   FROM events e
 )
 SELECT clan_tag,
   sum(CASE WHEN donations_at_leave IS NULL OR effective_donations_baseline IS NULL THEN 0
            WHEN donations_at_leave>=effective_donations_baseline THEN donations_at_leave-effective_donations_baseline
            ELSE donations_at_leave END)::bigint,
   sum(CASE WHEN received_at_leave IS NULL OR effective_received_baseline IS NULL THEN 0
            WHEN received_at_leave>=effective_received_baseline THEN received_at_leave-effective_received_baseline
            ELSE received_at_leave END)::bigint,
   count(*) FILTER (WHERE donations_at_join IS NOT NULL AND
     (CASE WHEN donations_at_leave>=effective_donations_baseline
           THEN donations_at_leave-effective_donations_baseline ELSE donations_at_leave END)>0)::bigint
 FROM calculated GROUP BY clan_tag;
$function$;
