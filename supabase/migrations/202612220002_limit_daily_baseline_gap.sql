-- Keep daily donation baselines within 15 minutes of the actual period boundary.
-- Prevent a late first snapshot from being treated as a valid start-of-day baseline.
DO $migration$
DECLARE
  v_def text;
  v_old text;
BEGIN
  v_def := pg_get_functiondef('public.cod_daily_clan_totals(text,timestamptz,timestamptz,timestamptz,boolean)'::regprocedure);
  v_old := 'AND ps.captured_at < cp.current_at';
  IF position(v_old in v_def) = 0 THEN
    RAISE EXCEPTION 'Expected baseline predicate not found in cod_daily_clan_totals';
  END IF;
  IF position('cp.baseline_start ELSE p_window_start END + interval ''15 minutes''' in v_def) = 0 THEN
    v_def := replace(v_def, v_old, v_old || E'\n      AND ps.captured_at <= (CASE WHEN cp.baseline_start > p_window_start THEN cp.baseline_start ELSE p_window_start END) + interval ''15 minutes''');
    EXECUTE v_def;
  END IF;

  v_def := pg_get_functiondef('public.cod_player_rankings(timestamptz)'::regprocedure);
  v_old := 'AND s.captured_at < p.current_at';
  IF position(v_old in v_def) = 0 THEN
    RAISE EXCEPTION 'Expected baseline predicate not found in cod_player_rankings';
  END IF;
  IF position('p.period_start ELSE p.daily_reset END + interval ''15 minutes''' in v_def) = 0 THEN
    v_def := replace(v_def, v_old, v_old || E'\n      AND s.captured_at <= (CASE WHEN p.period_start > p.daily_reset THEN p.period_start ELSE p.daily_reset END) + interval ''15 minutes''');
    EXECUTE v_def;
  END IF;
END
$migration$;