-- Align COD current-season donation totals with Supercell's season counters.
-- Current-member totals include the full season-to-date counters. Departed-player
-- deltas remain separately calculated by cod_departed_totals for Minus Donation.
DO $migration$
DECLARE
  v_def text;
  v_old text;
BEGIN
  v_def := pg_get_functiondef('public.cod_season_clan_totals()'::regprocedure);
  v_old := 'COALESCE(SUM(CASE WHEN cm.donations_at_join IS NULL THEN 0 WHEN cm.donations >= cm.donations_at_join THEN cm.donations - cm.donations_at_join ELSE GREATEST(cm.donations,0) END),0)';
  IF position(v_old in v_def) > 0 THEN
    v_def := replace(v_def, v_old, 'COALESCE(SUM(GREATEST(COALESCE(cm.donations,0),0)),0)');
  END IF;
  v_old := 'COALESCE(SUM(CASE WHEN cm.received_at_join IS NULL THEN 0 WHEN cm.donations_received >= cm.received_at_join THEN cm.donations_received - cm.received_at_join ELSE GREATEST(cm.donations_received,0) END),0)';
  IF position(v_old in v_def) > 0 THEN
    v_def := replace(v_def, v_old, 'COALESCE(SUM(GREATEST(COALESCE(cm.donations_received,0),0)),0)');
  END IF;
  v_old := 'AND cm.last_seen_at <= now()+interval ''1 minute''';
  IF position(v_old in v_def) > 0 AND position('cod_pending_departures' in v_def) = 0 THEN
    v_def := replace(v_def, v_old, v_old || E'\n   AND NOT EXISTS (SELECT 1 FROM public.cod_pending_departures p WHERE p.clan_tag=cm.clan_tag AND p.player_tag=cm.player_tag)');
  END IF;
  EXECUTE v_def;

  v_def := pg_get_functiondef('public.cod_player_rankings(timestamptz)'::regprocedure);
  v_old := '''donations'',CASE WHEN donations_at_join IS NULL THEN NULL WHEN donations>=donations_at_join THEN donations-donations_at_join ELSE greatest(coalesce(donations,0),0) END,';
  IF position(v_old in v_def) > 0 THEN
    v_def := replace(v_def, v_old, '''donations'',greatest(coalesce(donations,0),0),');
  END IF;
  v_old := '''donations_received'',CASE WHEN received_at_join IS NULL THEN NULL WHEN donations_received>=received_at_join THEN donations_received-received_at_join ELSE greatest(coalesce(donations_received,0),0) END,';
  IF position(v_old in v_def) > 0 THEN
    v_def := replace(v_def, v_old, '''donations_received'',greatest(coalesce(donations_received,0),0),');
  END IF;
  v_old := 'AND cm.last_seen_at<=p_now+interval ''1 minute''';
  IF position(v_old in v_def) > 0 AND position('cod_pending_departures' in v_def) = 0 THEN
    v_def := replace(v_def, v_old, v_old || E'\n   AND NOT EXISTS (SELECT 1 FROM public.cod_pending_departures p WHERE p.clan_tag=cm.clan_tag AND p.player_tag=cm.player_tag)');
  END IF;
  EXECUTE v_def;
END;
$migration$;
