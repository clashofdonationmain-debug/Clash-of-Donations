-- Aggregate departed-player donation totals inside Postgres.
-- This avoids transferring thousands of historical rows to Cloudflare for every public request.
create or replace function public.cod_departed_totals(p_clan_tags text[] default null)
returns table (
  clan_tag text,
  donated bigint,
  received bigint,
  player_count bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    d.clan_tag,
    coalesce(sum(greatest(coalesce(d.donations_at_leave, 0), 0)), 0)::bigint as donated,
    coalesce(sum(greatest(coalesce(d.received_at_leave, 0), 0)), 0)::bigint as received,
    count(*) filter (where coalesce(d.donations_at_leave, 0) > 0)::bigint as player_count
  from public.cod_departed_members d
  where p_clan_tags is null or d.clan_tag = any(p_clan_tags)
  group by d.clan_tag;
$$;

revoke all on function public.cod_departed_totals(text[]) from public, anon, authenticated;
grant execute on function public.cod_departed_totals(text[]) to service_role;
