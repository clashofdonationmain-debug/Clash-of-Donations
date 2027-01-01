create or replace function public.cod_departed_player_rows(p_clan_tag text)
returns table(player_tag text, player_name text, donations bigint, received bigint, left_at timestamptz)
language sql stable set search_path to 'public'
as $function$
with season as (
 select coalesce(season_start_at,season_rollover_at) start_at from public.cod_site_settings where id=1
), events as (
 select d.*,
 row_number() over(partition by d.clan_tag,d.player_tag order by d.left_at,d.id) event_no,
 lag(d.donations_at_leave) over(partition by d.clan_tag,d.player_tag order by d.left_at,d.id) previous_donations_at_leave,
 lag(d.received_at_leave) over(partition by d.clan_tag,d.player_tag order by d.left_at,d.id) previous_received_at_leave,
 pre.donations pre_season_donations,pre.donations_received pre_season_received
 from public.cod_departed_members d cross join season s
 left join lateral (
  select ps.donations,ps.donations_received from public.player_snapshots ps
  where ps.clan_tag=d.clan_tag and ps.player_tag=d.player_tag and ps.captured_at<=s.start_at
  order by ps.captured_at desc limit 1
 ) pre on true
 where d.clan_tag=p_clan_tag and (s.start_at is null or d.left_at>=s.start_at)
 and not exists(select 1 from public.cod_current_members cm where cm.clan_tag=d.clan_tag and cm.player_tag=d.player_tag)
), baselines as (
 select e.*,
 case when e.event_no=1 and coalesce(e.donations_at_join,0)=0 and coalesce(e.pre_season_donations,0)>0 then e.pre_season_donations
      when e.event_no>1 and coalesce(e.donations_at_join,0)=0 and coalesce(e.previous_donations_at_leave,0)>0 then e.previous_donations_at_leave
      else e.donations_at_join end effective_donations_baseline,
 case when e.event_no=1 and coalesce(e.received_at_join,0)=0 and coalesce(e.pre_season_received,0)>0 then e.pre_season_received
      when e.event_no>1 and coalesce(e.received_at_join,0)=0 and coalesce(e.previous_received_at_leave,0)>0 then e.previous_received_at_leave
      else e.received_at_join end effective_received_baseline
 from events e
), deltas as (
 select b.*,
 case when b.donations_at_leave is null or b.effective_donations_baseline is null then 0
      when b.donations_at_leave>=b.effective_donations_baseline then b.donations_at_leave-b.effective_donations_baseline
      else greatest(b.donations_at_leave,0) end donation_delta,
 case when b.received_at_leave is null or b.effective_received_baseline is null then 0
      when b.received_at_leave>=b.effective_received_baseline then b.received_at_leave-b.effective_received_baseline
      else greatest(b.received_at_leave,0) end received_delta
 from baselines b
)
select d.player_tag,d.player_name,d.donation_delta::bigint,d.received_delta::bigint,d.left_at
from deltas d where d.donation_delta>0 or d.received_delta>0;
$function$;