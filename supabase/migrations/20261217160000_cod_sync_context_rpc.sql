-- Reduce scheduled COD sync database round trips by combining two reads into one RPC.
create or replace function public.cod_sync_context()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'approved',
    coalesce((
      select jsonb_agg(to_jsonb(c) order by c.tag)
      from (
        select tag, tracking_started_at
        from public.clans
        where approved = true
          and removed_at is null
          and tracking_started_at is not null
      ) as c
    ), '[]'::jsonb),
    'seasonSettings',
    coalesce((
      select to_jsonb(s)
      from (
        select season_start_at, season_end_at, season_key
        from public.cod_site_settings
        where id = 1
      ) as s
    ), '{}'::jsonb)
  );
$$;

revoke all on function public.cod_sync_context() from public, anon, authenticated;
grant execute on function public.cod_sync_context() to service_role;
