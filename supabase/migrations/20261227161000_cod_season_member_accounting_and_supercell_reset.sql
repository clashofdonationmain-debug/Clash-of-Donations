-- COD season/member accounting:
-- * Clan Total includes only currently active members' contribution since joining.
-- * Departed contributions are excluded from Clan Total and exposed separately as Minus Donation.
-- * Player totals use the join baseline, not the raw cumulative API counter.
-- * A Supercell season counter drop resets the active member's baseline to zero.
CREATE OR REPLACE FUNCTION public.cod_player_rankings(p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
WITH india AS (
  SELECT CASE
    WHEN ((date_trunc('day', p_now AT TIME ZONE 'Asia/Kolkata') + time '10:30') AT TIME ZONE 'Asia/Kolkata') > p_now
    THEN ((date_trunc('day', p_now AT TIME ZONE 'Asia/Kolkata') + time '10:30') AT TIME ZONE 'Asia/Kolkata') - interval '1 day'
    ELSE ((date_trunc('day', p_now AT TIME ZONE 'Asia/Kolkata') + time '10:30') AT TIME ZONE 'Asia/Kolkata')
  END AS daily_reset
),
current_rows AS (
  SELECT cm.clan_tag,cm.player_tag,cm.player_name,cm.exp_level,cm.town_hall_level,
    cm.donations,cm.donations_received,cm.donations_at_join,cm.received_at_join,
    cm.last_seen_at AS captured_at,p_now AS current_at,c.name AS clan_name,
    c.badge_url AS clan_badge_url,c.tracking_started_at,
    greatest(i.daily_reset,c.tracking_started_at,cm.joined_at) AS period_start,i.daily_reset
  FROM public.clans c
  JOIN public.cod_current_members cm ON cm.clan_tag=c.tag
    AND cm.last_seen_at >= p_now-interval '15 minutes'
    AND cm.last_seen_at <= p_now+interval '1 minute'
  CROSS JOIN india i
  WHERE c.approved=true AND c.removed_at IS NULL AND c.tracking_started_at IS NOT NULL
),
with_baseline AS (
  SELECT p.*,b.donations AS baseline_donations,b.donations_received AS baseline_received,b.captured_at AS baseline_at
  FROM current_rows p
  LEFT JOIN LATERAL (
    SELECT s.donations,s.donations_received,s.captured_at
    FROM public.player_snapshots s
    WHERE s.clan_tag=p.clan_tag AND s.player_tag=p.player_tag
      AND s.captured_at >= CASE WHEN p.period_start>p.daily_reset THEN p.period_start ELSE p.period_start-interval '15 minutes' END
      AND s.captured_at<p.current_at
      AND s.captured_at <= (CASE WHEN p.period_start>p.daily_reset THEN p.period_start ELSE p.daily_reset END)+interval '15 minutes'
    ORDER BY
      CASE WHEN p.period_start>p.daily_reset THEN s.captured_at END ASC NULLS LAST,
      CASE WHEN p.period_start<=p.daily_reset AND s.captured_at<=p.period_start THEN 0 ELSE 1 END,
      CASE WHEN p.period_start<=p.daily_reset AND s.captured_at<=p.period_start THEN s.captured_at END DESC NULLS LAST,
      CASE WHEN p.period_start<=p.daily_reset AND s.captured_at>p.period_start THEN s.captured_at END ASC NULLS LAST
    LIMIT 1
  ) b ON true
),
players AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'player_tag',player_tag,'player_name',player_name,'exp_level',coalesce(exp_level,0),
    'town_hall_level',town_hall_level,
    'donations',CASE WHEN donations>=coalesce(donations_at_join,donations) THEN donations-coalesce(donations_at_join,donations) ELSE greatest(coalesce(donations,0),0) END,
    'donations_received',CASE WHEN donations_received>=coalesce(received_at_join,donations_received) THEN donations_received-coalesce(received_at_join,donations_received) ELSE greatest(coalesce(donations_received,0),0) END,
    'daily_donated',CASE WHEN baseline_at IS NOT NULL AND current_at>baseline_at AND donations>=baseline_donations THEN donations-baseline_donations ELSE NULL END,
    'daily_received',CASE WHEN baseline_at IS NOT NULL AND current_at>baseline_at AND donations_received>=baseline_received THEN donations_received-baseline_received ELSE NULL END,
    'clan_tag',clan_tag,'clan_name',clan_name,'clan_badge_url',clan_badge_url,'captured_at',captured_at
  ) ORDER BY captured_at DESC),'[]'::jsonb) AS rows,max(captured_at) AS updated_at,count(*)::integer AS player_count
  FROM with_baseline
)
SELECT jsonb_build_object('players',rows,'player_count',player_count,'updated_at',updated_at,
  'daily_reset','10:30 AM','timezone','Asia/Kolkata') FROM players;
$function$
;

CREATE OR REPLACE FUNCTION public.cod_season_clan_totals()
 RETURNS TABLE(clan_tag text, donated bigint, received bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH active AS (
    SELECT cm.clan_tag,
      coalesce(sum(CASE WHEN cm.donations >= coalesce(cm.donations_at_join,cm.donations)
        THEN cm.donations-coalesce(cm.donations_at_join,cm.donations)
        ELSE greatest(coalesce(cm.donations,0),0) END),0)::bigint AS donated,
      coalesce(sum(CASE WHEN cm.donations_received >= coalesce(cm.received_at_join,cm.donations_received)
        THEN cm.donations_received-coalesce(cm.received_at_join,cm.donations_received)
        ELSE greatest(coalesce(cm.donations_received,0),0) END),0)::bigint AS received
    FROM public.cod_current_members cm
    WHERE cm.last_seen_at >= now()-interval '15 minutes'
      AND cm.last_seen_at <= now()+interval '1 minute'
    GROUP BY cm.clan_tag
  )
  SELECT c.tag,coalesce(a.donated,0)::bigint,coalesce(a.received,0)::bigint
  FROM public.clans c
  LEFT JOIN active a ON a.clan_tag=c.tag
  WHERE c.approved=true AND c.removed_at IS NULL AND c.tracking_started_at IS NOT NULL;
$function$
;

CREATE OR REPLACE FUNCTION public.cod_sync_ingest(p_clan_tag text, p_season_key text, p_clan_profile jsonb, p_donated bigint, p_received bigint, p_member_count integer, p_player_rows jsonb, p_dry_run boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_now timestamptz := clock_timestamp();
  v_latest_clan public.clan_snapshots%rowtype;
  v_profile public.clans%rowtype;
  v_prev_checked_at timestamptz;
  v_member_changed boolean := false;
  v_roster_heartbeat boolean := false;
  v_clan_snapshot_due boolean := false;
  v_profile_changed boolean := false;
  v_departed_count integer := 0;
  v_snapshot_count integer := 0;
  v_roster_count integer := 0;
  v_rows integer := 0;
begin
  if p_clan_tag is null or p_season_key is null or jsonb_typeof(p_player_rows) <> 'array' then
    raise exception 'Invalid COD sync ingestion payload';
  end if;
  create temporary table if not exists cod_ingest_rows (
    clan_tag text, player_tag text, player_name text, exp_level integer,
    town_hall_level integer, donations bigint, donations_received bigint,
    last_seen_at timestamptz, joined_at timestamptz,
    donations_at_join bigint, received_at_join bigint
  ) on commit drop;
  truncate cod_ingest_rows;
  insert into cod_ingest_rows
  select p_clan_tag, upper(trim(x.player_tag)), coalesce(x.player_name,''),
         greatest(0,coalesce(x.exp_level,0)), x.town_hall_level,
         greatest(0,coalesce(x.donations,0)), greatest(0,coalesce(x.donations_received,0)),
         v_now, coalesce(cm.joined_at,v_now),
         coalesce(cm.donations_at_join,greatest(0,coalesce(x.donations,0))),
         coalesce(cm.received_at_join,greatest(0,coalesce(x.donations_received,0)))
  from jsonb_to_recordset(p_player_rows) as x(
    player_tag text, player_name text, exp_level integer, town_hall_level integer,
    donations bigint, donations_received bigint
  )
  left join public.cod_current_members cm
    on cm.clan_tag=p_clan_tag and cm.player_tag=upper(trim(x.player_tag))
  where x.player_tag is not null and trim(x.player_tag) <> '';
  select count(*) into v_rows from cod_ingest_rows;
  if v_rows=0 or v_rows > 100 then raise exception 'Roster size invalid: %',v_rows; end if;
  select * into v_profile from public.clans where tag=p_clan_tag for update;
  if not found then raise exception 'Clan is not registered'; end if;
  select checked_at into v_prev_checked_at from public.cod_sync_status where clan_tag=p_clan_tag;
  v_profile_changed :=
    coalesce(v_profile.name,'') <> coalesce(p_clan_profile->>'name','')
    or coalesce(v_profile.leader_name,'') <> coalesce(p_clan_profile->>'leader_name','')
    or coalesce(v_profile.leader_player_tag,'') <> coalesce(p_clan_profile->>'leader_player_tag','')
    or coalesce(v_profile.description,'') <> coalesce(p_clan_profile->>'description','')
    or coalesce(v_profile.badge_url,'') <> coalesce(p_clan_profile->>'badge_url','');
  select * into v_latest_clan from public.clan_snapshots
   where clan_tag=p_clan_tag and season_key=p_season_key
   order by captured_at desc limit 1;
  v_clan_snapshot_due := not found
    or v_latest_clan.donated <> p_donated
    or v_latest_clan.received <> p_received
    or coalesce(v_latest_clan.member_count,0) <> p_member_count
    or v_latest_clan.captured_at <= v_now - interval '10 minutes';
  v_roster_heartbeat := exists (
    select 1 from public.cod_current_members
    where clan_tag=p_clan_tag and (last_seen_at is null or last_seen_at <= v_now - interval '10 minutes')
  );
  v_member_changed := exists (
    select 1 from cod_ingest_rows n
    left join public.cod_current_members o on o.clan_tag=n.clan_tag and o.player_tag=n.player_tag
    where o.player_tag is null or o.player_name is distinct from n.player_name
       or o.exp_level is distinct from n.exp_level or o.town_hall_level is distinct from n.town_hall_level
       or o.donations is distinct from n.donations or o.donations_received is distinct from n.donations_received
       or o.donations_at_join is null or o.received_at_join is null
  ) or exists (
    select 1 from public.cod_current_members o
    where o.clan_tag=p_clan_tag and not exists(select 1 from cod_ingest_rows n where n.player_tag=o.player_tag)
  );
  select count(*) into v_departed_count
    from public.cod_current_members o
   where o.clan_tag=p_clan_tag and (o.donations>0 or o.donations_received>0)
     and not exists(select 1 from cod_ingest_rows n where n.player_tag=o.player_tag);
  select count(*) into v_snapshot_count
    from cod_ingest_rows n
    left join lateral (
      select ps.* from public.player_snapshots ps
       where ps.clan_tag=p_clan_tag and ps.player_tag=n.player_tag
         and ps.captured_at >= v_now - interval '12 minutes'
       order by ps.captured_at desc limit 1
    ) s on true
   where s.player_tag is null or n.donations is distinct from s.donations
      or n.donations_received is distinct from s.donations_received
      or n.exp_level is distinct from s.exp_level
      or n.town_hall_level is distinct from s.town_hall_level
      or s.captured_at <= v_now - interval '10 minutes';
  if not p_dry_run then
    if v_profile_changed then
      update public.clans set name=coalesce(p_clan_profile->>'name',name),
        leader_name=coalesce(p_clan_profile->>'leader_name',leader_name),
        leader_player_tag=nullif(p_clan_profile->>'leader_player_tag',''),
        description=coalesce(p_clan_profile->>'description',description),
        badge_url=nullif(p_clan_profile->>'badge_url','')
      where tag=p_clan_tag;
    end if;
    insert into public.cod_departed_members(
      clan_tag,player_tag,player_name,exp_level,town_hall_level,
      donations_at_leave,received_at_leave,left_at,donations_at_join,received_at_join
    )
    select o.clan_tag,o.player_tag,o.player_name,o.exp_level,o.town_hall_level,
           o.donations,o.donations_received,v_now,
           coalesce(o.donations_at_join,o.donations),coalesce(o.received_at_join,o.donations_received)
      from public.cod_current_members o
     where o.clan_tag=p_clan_tag and (o.donations>0 or o.donations_received>0)
       and not exists(select 1 from cod_ingest_rows n where n.player_tag=o.player_tag)
    on conflict do nothing;
    delete from public.cod_current_members o
     where o.clan_tag=p_clan_tag
       and not exists(select 1 from cod_ingest_rows n where n.player_tag=o.player_tag);
    if true then -- Always refresh current member rows on every successful official API poll.
      insert into public.cod_current_members(
        clan_tag,player_tag,player_name,exp_level,town_hall_level,
        donations,donations_received,last_seen_at,joined_at,donations_at_join,received_at_join
      )
      select clan_tag,player_tag,player_name,exp_level,town_hall_level,
             donations,donations_received,v_now,joined_at,donations_at_join,received_at_join from cod_ingest_rows
      on conflict(clan_tag,player_tag) do update set
        player_name=excluded.player_name,exp_level=excluded.exp_level,
        town_hall_level=excluded.town_hall_level,donations=excluded.donations,
        donations_received=excluded.donations_received,last_seen_at=excluded.last_seen_at,
        donations_at_join=CASE WHEN excluded.donations < cod_current_members.donations THEN 0 ELSE coalesce(cod_current_members.donations_at_join,excluded.donations_at_join) END,
        received_at_join=CASE WHEN excluded.donations_received < cod_current_members.donations_received THEN 0 ELSE coalesce(cod_current_members.received_at_join,excluded.received_at_join) END;
      get diagnostics v_roster_count = row_count;
    end if;
    insert into public.player_snapshots(
      clan_tag,player_tag,player_name,exp_level,town_hall_level,
      donations,donations_received,captured_at
    )
    select n.clan_tag,n.player_tag,n.player_name,n.exp_level,n.town_hall_level,
           n.donations,n.donations_received,v_now
      from cod_ingest_rows n
      left join lateral (
        select ps.* from public.player_snapshots ps
         where ps.clan_tag=p_clan_tag and ps.player_tag=n.player_tag
           and ps.captured_at >= v_now - interval '12 minutes'
         order by ps.captured_at desc limit 1
      ) s on true
     where s.player_tag is null or n.donations is distinct from s.donations
        or n.donations_received is distinct from s.donations_received
        or n.exp_level is distinct from s.exp_level
        or n.town_hall_level is distinct from s.town_hall_level
        or s.captured_at <= v_now - interval '10 minutes'
    on conflict (clan_tag,player_tag,snapshot_bucket) do update set
      player_name=excluded.player_name,exp_level=excluded.exp_level,
      town_hall_level=excluded.town_hall_level,donations=excluded.donations,
      donations_received=excluded.donations_received,captured_at=excluded.captured_at;
    get diagnostics v_snapshot_count = row_count;
    if v_clan_snapshot_due then
      insert into public.clan_snapshots(clan_tag,season_key,clan_rank,donated,received,member_count,captured_at)
      values(p_clan_tag,p_season_key,null,p_donated,p_received,p_member_count,v_now);
    end if;
  end if;
  return jsonb_build_object('ok',true,'dry_run',p_dry_run,'clan_tag',p_clan_tag,
    'roster_size',v_rows,'profile_changed',v_profile_changed,'clan_snapshot_due',v_clan_snapshot_due,
    'current_roster_changed',v_member_changed,'roster_heartbeat_due',v_roster_heartbeat,
    'departed_to_archive',v_departed_count,'player_snapshots_due',v_snapshot_count,
    'current_rows_written',case when p_dry_run then 0 else v_roster_count end,
    'previous_checked_at',v_prev_checked_at);
end;
$function$
;
