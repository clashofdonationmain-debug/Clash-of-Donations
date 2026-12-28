-- Prevent out-of-order roster responses from creating false departures.
CREATE TABLE IF NOT EXISTS public.cod_sync_observations (
  clan_tag text PRIMARY KEY REFERENCES public.clans(tag) ON DELETE CASCADE,
  observed_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cod_sync_observations ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.cod_sync_ingest_batch(p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
DECLARE v_item jsonb; v_result jsonb; v_results jsonb:='[]'::jsonb; v_tag text; v_observed_at timestamptz; v_last_observed_at timestamptz;
BEGIN
 IF jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items)>10 THEN RAISE EXCEPTION 'Invalid COD sync batch'; END IF;
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
  v_tag:=upper(trim(coalesce(v_item->>'p_clan_tag','')));
  BEGIN
   v_observed_at:=coalesce(nullif(v_item->>'p_observed_at','')::timestamptz,clock_timestamp());
   PERFORM 1 FROM public.clans WHERE tag=v_tag FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Clan is not registered'; END IF;
   SELECT observed_at INTO v_last_observed_at FROM public.cod_sync_observations WHERE clan_tag=v_tag FOR UPDATE;
   IF v_last_observed_at IS NOT NULL AND v_observed_at<=v_last_observed_at THEN
    v_results:=v_results||jsonb_build_array(jsonb_build_object('clan_tag',v_tag,'ok',true,'ingest',jsonb_build_object('ok',true,'dry_run',false,'stale_ignored',true,'observed_at',v_observed_at)));
    CONTINUE;
   END IF;
   INSERT INTO public.cod_sync_observations(clan_tag,observed_at,updated_at) VALUES(v_tag,v_observed_at,now())
   ON CONFLICT(clan_tag) DO UPDATE SET observed_at=excluded.observed_at,updated_at=excluded.updated_at;
   v_result:=public.cod_sync_ingest(v_item->>'p_clan_tag',v_item->>'p_season_key',v_item->'p_clan_profile',(v_item->>'p_donated')::bigint,(v_item->>'p_received')::bigint,(v_item->>'p_member_count')::integer,v_item->'p_player_rows',coalesce((v_item->>'p_dry_run')::boolean,false));
   v_results:=v_results||jsonb_build_array(jsonb_build_object('clan_tag',v_tag,'ok',coalesce((v_result->>'ok')::boolean,false),'ingest',v_result));
  EXCEPTION WHEN OTHERS THEN
   v_results:=v_results||jsonb_build_array(jsonb_build_object('clan_tag',v_tag,'ok',false,'error','Clan ingestion failed','detail',left(sqlerrm,500)));
  END;
 END LOOP;
 RETURN v_results;
END;
$function$;

-- Reconcile repeated departure events as a sequence to avoid recounting
-- donations already included in a player's previous leave event.
CREATE OR REPLACE FUNCTION public.cod_departed_totals(p_clan_tags text[] DEFAULT NULL::text[])
RETURNS TABLE(clan_tag text,donated bigint,received bigint,player_count bigint)
LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$
WITH season AS (SELECT coalesce(season_start_at,season_rollover_at) start_at FROM public.cod_site_settings WHERE id=1),
events AS (
 SELECT d.*,row_number() OVER(PARTITION BY d.clan_tag,d.player_tag ORDER BY d.left_at,d.id) event_no,
 lag(d.donations_at_leave) OVER(PARTITION BY d.clan_tag,d.player_tag ORDER BY d.left_at,d.id) previous_donations_at_leave,
 lag(d.received_at_leave) OVER(PARTITION BY d.clan_tag,d.player_tag ORDER BY d.left_at,d.id) previous_received_at_leave,
 pre.donations pre_season_donations,pre.donations_received pre_season_received
 FROM public.cod_departed_members d CROSS JOIN season s
 LEFT JOIN LATERAL(SELECT ps.donations,ps.donations_received FROM public.player_snapshots ps WHERE ps.clan_tag=d.clan_tag AND ps.player_tag=d.player_tag AND ps.captured_at<=s.start_at ORDER BY ps.captured_at DESC LIMIT 1) pre ON true
 WHERE (p_clan_tags IS NULL OR d.clan_tag=ANY(p_clan_tags)) AND (s.start_at IS NULL OR d.left_at>=s.start_at)
), baselines AS (
 SELECT e.*,
 CASE WHEN event_no=1 AND coalesce(donations_at_join,0)=0 AND coalesce(pre_season_donations,0)>0 THEN pre_season_donations
      WHEN event_no>1 AND coalesce(donations_at_join,0)=0 AND coalesce(previous_donations_at_leave,0)>0 THEN previous_donations_at_leave ELSE donations_at_join END effective_donations_baseline,
 CASE WHEN event_no=1 AND coalesce(received_at_join,0)=0 AND coalesce(pre_season_received,0)>0 THEN pre_season_received
      WHEN event_no>1 AND coalesce(received_at_join,0)=0 AND coalesce(previous_received_at_leave,0)>0 THEN previous_received_at_leave ELSE received_at_join END effective_received_baseline
 FROM events e
), deltas AS (
 SELECT b.*,
 CASE WHEN donations_at_leave IS NULL OR effective_donations_baseline IS NULL THEN 0 WHEN donations_at_leave>=effective_donations_baseline THEN donations_at_leave-effective_donations_baseline ELSE greatest(donations_at_leave,0) END donation_delta,
 CASE WHEN received_at_leave IS NULL OR effective_received_baseline IS NULL THEN 0 WHEN received_at_leave>=effective_received_baseline THEN received_at_leave-effective_received_baseline ELSE greatest(received_at_leave,0) END received_delta
 FROM baselines b
)
SELECT clan_tag,coalesce(sum(donation_delta),0)::bigint donated,coalesce(sum(received_delta),0)::bigint received,count(DISTINCT player_tag) FILTER(WHERE donation_delta>0)::bigint player_count
FROM deltas GROUP BY clan_tag;
$function$;
