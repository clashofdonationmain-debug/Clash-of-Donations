-- Keep departed-player donations in current-season clan totals.
-- A member's contribution is measured only during their stay in this clan.
create or replace function public.cod_season_clan_totals()
returns table(clan_tag text, donated bigint, received bigint)
language sql stable set search_path=public
as $$
 with active as (
  select cm.clan_tag,
   coalesce(sum(greatest(coalesce(cm.donations,0),0)),0)::bigint as donated,
   coalesce(sum(greatest(coalesce(cm.donations_received,0),0)),0)::bigint as received
  from public.cod_current_members cm
  where cm.last_seen_at >= now()-interval '15 minutes'
    and cm.last_seen_at <= now()+interval '1 minute'
  group by cm.clan_tag
 ),
 departed as (
  select d.clan_tag,
   coalesce(sum(case when d.donations_at_join is null then 0
     when d.donations_at_leave>=d.donations_at_join then d.donations_at_leave-d.donations_at_join
     else d.donations_at_leave end),0)::bigint as donated,
   coalesce(sum(case when d.received_at_join is null then 0
     when d.received_at_leave>=d.received_at_join then d.received_at_leave-d.received_at_join
     else d.received_at_leave end),0)::bigint as received
  from public.cod_departed_members d
  cross join (select season_start_at from public.cod_site_settings where id=1) s
  where s.season_start_at is not null and d.left_at>=s.season_start_at
  group by d.clan_tag
 )
 select c.tag,
  (coalesce(a.donated,0)+coalesce(d.donated,0))::bigint,
  (coalesce(a.received,0)+coalesce(d.received,0))::bigint
 from public.clans c
 left join active a on a.clan_tag=c.tag
 left join departed d on d.clan_tag=c.tag
 where c.approved=true and c.removed_at is null and c.tracking_started_at is not null;
$$;
