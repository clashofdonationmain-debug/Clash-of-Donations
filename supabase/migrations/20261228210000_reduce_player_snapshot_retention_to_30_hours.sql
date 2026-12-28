-- Reduce operational player snapshot retention to 30 hours.
-- The 30-hour window preserves the previous 10:30 IST daily baseline through
-- the 03:00 UTC cleanup and retains hourly baselines with a safety margin.
-- Verified season archives live in separate tables and are not touched.
DELETE FROM public.player_snapshots
WHERE captured_at < now() - interval '30 hours';
