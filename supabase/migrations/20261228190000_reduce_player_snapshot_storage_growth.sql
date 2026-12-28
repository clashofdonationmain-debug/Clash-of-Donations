-- Reduce COD snapshot growth without deleting historical rows or weakening donation accounting.
-- Player snapshots are now event-driven: save only when a player's tracked values change.
-- The current roster table continues to refresh on every successful API poll.
-- Clan snapshots retain their existing 10-minute heartbeat for clan-level history.

DO $$
DECLARE
  v_def text;
  v_old text;
  v_new text;
  v_count integer;
BEGIN
  v_def := pg_get_functiondef(
    'public.cod_sync_ingest(text,text,jsonb,bigint,bigint,integer,jsonb,boolean)'::regprocedure
  );
  v_old := 'and ps.captured_at>=v_now-interval ''12 minutes''';
  v_count := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
  IF v_count <> 2 THEN RAISE EXCEPTION 'Expected two player snapshot recency filters, found %', v_count; END IF;
  v_def := replace(v_def, v_old, '');
  v_old := 'or s.captured_at<=v_now-interval ''10 minutes''';
  v_count := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
  IF v_count <> 2 THEN RAISE EXCEPTION 'Expected two forced player snapshot heartbeat conditions, found %', v_count; END IF;
  v_def := replace(v_def, v_old, '');
  EXECUTE v_def;

  v_def := pg_get_functiondef(
    'public.cod_daily_clan_totals(text,timestamptz,timestamptz,timestamptz,boolean)'::regprocedure
  );
  v_new := regexp_replace(
    v_def,
    E'greatest\\(p_tracking_started_at,\\s*p_window_start\\)\\s*-\\s*interval ''15 minutes''',
    'p_tracking_started_at',
    'g'
  );
  IF v_new = v_def THEN RAISE EXCEPTION 'Daily totals baseline filter was not found'; END IF;
  EXECUTE v_new;

  v_def := pg_get_functiondef('public.cod_player_rankings(timestamptz)'::regprocedure);
  v_new := regexp_replace(
    v_def,
    E'p\\.period_start\\s*-\\s*interval ''15 minutes''',
    'p.tracking_started_at',
    'g'
  );
  IF v_new = v_def THEN RAISE EXCEPTION 'Player ranking baseline filter was not found'; END IF;
  EXECUTE v_new;
END;
$$;

COMMENT ON TABLE public.player_snapshots IS
  'Event-driven player counter snapshots. A row is stored only when tracked player values change; unchanged roster heartbeats live in cod_current_members.';
