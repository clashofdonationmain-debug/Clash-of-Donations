ALTER TABLE public.player_snapshots SET (
  autovacuum_vacuum_threshold = 2000,
  autovacuum_vacuum_scale_factor = 0.05,
  autovacuum_analyze_threshold = 2000,
  autovacuum_analyze_scale_factor = 0.05
);
