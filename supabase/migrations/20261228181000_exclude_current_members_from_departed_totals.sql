create or replace function public.cod_departed_totals(p_clan_tags text[] default null)
returns table(clan_tag text, donated bigint, received bigint, player_count bigint)
language sql
stable
set search_path to 'public'
as $function$
with season as (
  select coalesce(season_start_at,season_rollover_at) as start_at
  from public.cod_site_settings where id=1
), events as (
  select d.*,
    row_number() over (partition by d.clan_tag,d.player_tag order by d.left_at,d.id) as event_no,
    lag(d.donations_at_leave) over (partition by d.clan_tag,d.player_tag order by d.left_at,d.id) as previous_donations_at_leave,
    lag(d.received_at_leave) over (partition by d.clan_tag,d.player_tag order by d.left_at,d.id) as previous_received_at_leave,
    pre.donations as pre_season_donations,
    pre.donations_received as pre_season_received
  from public.cod_departed_members d
  cross join season s
  left join lateral (
    select ps.donations,ps.donations_received
    from public.player_snapshots ps
    where ps.clan_tag=d.clan_tag and ps.player_tag=d.player_tag
      and ps.captured_at<=s.start_at
    order by ps.captured_at desc limit 1
  ) pre on true
  where (p_clan_tags is null or d.clan_tag=any(p_clan_tags))
    and (s.start_at is null or d.left_at>=s.start_at)
    and not exists (
      select 1 from public.cod_current_members cm
      where cm.clan_tag=d.clan_tag and cm.player_tag=d.player_tag
    )
), baselines as (
  select e.*,
    case
      when e.event_no=1 and coalesce(e.donations_at_join,0)=0 and coalesce(e.pre_season_donations,0)>0 then e.pre_season_donations
      when e.event_no>1 and coalesce(e.donations_at_join,0)=0 and coalesce(e.previous_donations_at_leave,0)>0 then e.previous_donations_at_leave
      else e.donations_at_join
    end as effective_donations_baseline,
    case
      when e.event_no=1 and coalesce(e.received_at_join,0)=0 and coalesce(e.pre_season_received,0)>0 then e.pre_season_received
      when e.event_no>1 and coalesce(e.received_at_join,0)=0 and coalesce(e.previous_received_at_leave,0)>0 then e.previous_received_at_leave
      else e.received_at_join
    end as effective_received_baseline
  from events e
), deltas as (
  select b.*,
    case when b.donations_at_leave is null or b.effective_donations_baseline is null then 0
      when b.donations_at_leave>=b.effective_donations_baseline then b.donations_at_leave-b.effective_donations_baseline
      else greatest(b.donations_at_leave,0) end as donation_delta,
    case when b.received_at_leave is null or b.effective_received_baseline is null then 0
      when b.received_at_leave>=b.effective_received_baseline then b.received_at_leave-b.effective_received_baseline
      else greatest(b.received_at_leave,0) end as received_delta
  from baselines b
)
select d.clan_tag,
  coalesce(sum(d.donation_delta),0)::bigint as donated,
  coalesce(sum(d.received_delta),0)::bigint as received,
  count(distinct d.player_tag) filter(where d.donation_delta>0)::bigint as player_count
from deltas d
group by d.clan_tag;
$function$;
