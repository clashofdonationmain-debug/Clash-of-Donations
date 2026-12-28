-- Capture the lightweight clan history snapshot once per day at/after 10:20 Asia/Kolkata.
-- Live COD ingestion and player donation snapshots continue on their existing schedule.
DO $migration$
DECLARE
  v_definition text;
  v_old text := 'v_latest_clan.captured_at<=v_now-interval ''10 minutes''';
  v_new text := 'v_now >= ((date_trunc(''day'', v_now AT TIME ZONE ''Asia/Kolkata'') + interval ''10 hours 20 minutes'') AT TIME ZONE ''Asia/Kolkata'') AND v_latest_clan.captured_at < ((date_trunc(''day'', v_now AT TIME ZONE ''Asia/Kolkata'') + interval ''10 hours 20 minutes'') AT TIME ZONE ''Asia/Kolkata'')';
BEGIN
  SELECT pg_get_functiondef(p.oid)
    INTO v_definition
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'cod_sync_ingest'
  ORDER BY p.oid DESC
  LIMIT 1;

  IF v_definition IS NULL THEN
    RAISE EXCEPTION 'public.cod_sync_ingest was not found';
  END IF;
  IF position(v_old in v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected 10-minute clan snapshot condition was not found; refusing to modify function';
  END IF;

  v_definition := replace(v_definition, v_old, v_new);
  EXECUTE v_definition;
END
$migration$;

COMMENT ON FUNCTION public.cod_sync_ingest(text,text,jsonb,bigint,bigint,integer,jsonb,boolean)
IS 'COD live ingestion; clan history snapshots are captured once daily at or after 10:20 Asia/Kolkata, while live roster and donation ingestion continues on the normal minute schedule.';
