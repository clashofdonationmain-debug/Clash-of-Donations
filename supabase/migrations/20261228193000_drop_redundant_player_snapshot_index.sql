-- The covering index has the same leading keys and timestamp ordering as this older
-- non-covering index, and EXPLAIN confirms snapshot lookups already use the covering index.
-- Drop only the redundant index; retain all rows and every unique/primary-key index.
DROP INDEX IF EXISTS public.player_snapshots_clan_player_time_idx;
