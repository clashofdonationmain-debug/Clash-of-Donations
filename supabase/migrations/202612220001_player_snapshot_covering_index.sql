-- Faster clan detail snapshot lookups.
-- Applied with CREATE INDEX CONCURRENTLY in production to avoid blocking writes.
-- IF NOT EXISTS keeps this migration safe when replayed against that database.
CREATE INDEX IF NOT EXISTS player_snapshots_clan_player_time_cover_idx
ON public.player_snapshots (clan_tag, player_tag, captured_at DESC)
INCLUDE (player_name, exp_level, donations, donations_received);
