-- Pending departures are only provisional: the sync collector confirms a
-- departure after two complete roster observations separated by at least
-- two minutes. Keep a player in active totals/rankings during that grace period.
DO $migration$
DECLARE v_def text;
BEGIN
  v_def := pg_get_functiondef('public.cod_season_clan_totals()'::regprocedure);
  v_def := replace(v_def, E'\n   AND NOT EXISTS (SELECT 1 FROM public.cod_pending_departures p WHERE p.clan_tag=cm.clan_tag AND p.player_tag=cm.player_tag)', '');
  EXECUTE v_def;

  v_def := pg_get_functiondef('public.cod_player_rankings(timestamptz)'::regprocedure);
  v_def := replace(v_def, E'\n   AND NOT EXISTS (SELECT 1 FROM public.cod_pending_departures p WHERE p.clan_tag=cm.clan_tag AND p.player_tag=cm.player_tag)', '');
  EXECUTE v_def;
END;
$migration$;
