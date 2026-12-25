-- Only verified Leave sessions with a captured join baseline contribute to Minus Donation.
-- Legacy rows without a baseline remain visible in the history, but never inflate the totals.
create or replace function public.cod_departed_totals(p_clan_tags text[] default null)
returns table(clan_tag text,donated bigint,received bigint,player_count bigint)
language sql stable set search_path=public as $function$
  select d.clan_tag,
    coalesce(sum(greatest(coalesce(d.donations_at_leave,0)-d.donations_at_join,0))
      filter(where d.donations_at_join is not null),0)::bigint as donated,
    coalesce(sum(greatest(coalesce(d.received_at_leave,0)-d.received_at_join,0))
      filter(where d.received_at_join is not null),0)::bigint as received,
    count(*) filter(
      where d.donations_at_join is not null
        and greatest(coalesce(d.donations_at_leave,0)-d.donations_at_join,0)>0
    )::bigint as player_count
  from public.cod_departed_members d
  where p_clan_tags is null or d.clan_tag=any(p_clan_tags)
  group by d.clan_tag;
$function$;
