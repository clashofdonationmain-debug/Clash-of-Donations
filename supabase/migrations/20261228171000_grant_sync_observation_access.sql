-- The sync RPC executes with the API role; allow it to persist observation order.
GRANT SELECT, INSERT, UPDATE ON TABLE public.cod_sync_observations TO service_role;
