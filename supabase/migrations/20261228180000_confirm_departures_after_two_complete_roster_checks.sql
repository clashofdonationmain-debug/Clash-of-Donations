create table if not exists public.cod_pending_departures (
  clan_tag text not null, player_tag text not null, player_name text,
  exp_level integer, town_hall_level integer,
  first_missing_at timestamptz not null, last_missing_at timestamptz not null,
  missing_observations integer not null default 1,
  donations_at_leave bigint, received_at_leave bigint,
  donations_at_join bigint, received_at_join bigint,
  primary key (clan_tag, player_tag)
);
create index if not exists cod_pending_departures_last_missing_idx
  on public.cod_pending_departures (last_missing_at);
grant select, insert, update, delete on public.cod_pending_departures to service_role;

do $migration$
declare
  v_def text;
  v_old_count text := $old$select count(*) into v_departed_count from public.cod_current_members o
 where o.clan_tag=p_clan_tag and not exists(select 1 from cod_ingest_rows n where n.player_tag=o.player_tag);$old$;
  v_new_count text := $new$select 0 into v_departed_count;$new$;
  v_new_archive text := $archive$
  delete from public.cod_pending_departures p
  where p.clan_tag=p_clan_tag
    and exists(select 1 from cod_ingest_rows n where n.player_tag=p.player_tag);

  insert into public.cod_pending_departures(
    clan_tag,player_tag,player_name,exp_level,town_hall_level,
    first_missing_at,last_missing_at,missing_observations,
    donations_at_leave,received_at_leave,donations_at_join,received_at_join
  )
  select o.clan_tag,o.player_tag,o.player_name,o.exp_level,o.town_hall_level,
         v_now,v_now,1,o.donations,o.donations_received,
         coalesce(o.donations_at_join,o.donations),coalesce(o.received_at_join,o.donations_received)
  from public.cod_current_members o
  where o.clan_tag=p_clan_tag
    and not exists(select 1 from cod_ingest_rows n where n.player_tag=o.player_tag)
  on conflict(clan_tag,player_tag) do update
    set last_missing_at=excluded.last_missing_at,
        missing_observations=public.cod_pending_departures.missing_observations+1;

  insert into public.cod_departed_members(
    clan_tag,player_tag,player_name,exp_level,town_hall_level,
    donations_at_leave,received_at_leave,left_at,donations_at_join,received_at_join
  )
  select p.clan_tag,p.player_tag,p.player_name,p.exp_level,p.town_hall_level,
         p.donations_at_leave,p.received_at_leave,p.first_missing_at,
         p.donations_at_join,p.received_at_join
  from public.cod_pending_departures p
  where p.clan_tag=p_clan_tag
    and p.missing_observations>=2
    and p.last_missing_at>=p.first_missing_at+interval '2 minutes'
  on conflict(clan_tag,player_tag,left_at) do nothing;
  get diagnostics v_departed_count=row_count;

  delete from public.cod_current_members o
  where o.clan_tag=p_clan_tag
    and not exists(select 1 from cod_ingest_rows n where n.player_tag=o.player_tag)
    and exists(
      select 1 from public.cod_pending_departures p
      where p.clan_tag=o.clan_tag and p.player_tag=o.player_tag
        and p.missing_observations>=2
        and p.last_missing_at>=p.first_missing_at+interval '2 minutes'
    );

  delete from public.cod_pending_departures p
  where p.clan_tag=p_clan_tag
    and p.missing_observations>=2
    and p.last_missing_at>=p.first_missing_at+interval '2 minutes';

$archive$;
  v_start integer;
  v_end integer;
begin
  v_def := pg_get_functiondef('public.cod_sync_ingest(text,text,jsonb,bigint,bigint,integer,jsonb,boolean)'::regprocedure);
  if position(v_old_count in v_def)=0 then
    raise exception 'Could not locate departure count block; migration stopped safely';
  end if;
  v_def := replace(v_def,v_old_count,v_new_count);
  v_start := position('  -- Archive the last known counters' in v_def);
  v_end := position('  insert into public.cod_current_members' in v_def);
  if v_start=0 or v_end<=v_start then
    raise exception 'Could not locate departure archive section; migration stopped safely';
  end if;
  v_def := left(v_def,v_start-1) || v_new_archive || substring(v_def from v_end);
  execute v_def;
end;
$migration$;
