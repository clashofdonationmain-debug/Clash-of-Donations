-- Atomic single-completed-season rollover for COD.
create or replace function public.cod_finalize_season_rollover(
  p_current_season_key text,
  p_boundary timestamptz,
  p_next_end timestamptz,
  p_next_key text
) returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_total integer;
  v_frozen integer;
  v_clan_rows integer;
begin
  if coalesce(trim(p_current_season_key),'') = '' or p_boundary is null
     or p_next_end is null or p_next_key is null or p_next_end <= p_boundary then
    raise exception 'Invalid season rollover parameters';
  end if;
  perform 1 from public.cod_site_settings
   where id = 1 and season_key = p_current_season_key and season_end_at <= now()
   for update;
  if not found then raise exception 'Season settings changed or the season has not ended'; end if;
  select count(*) into v_total from public.clans
   where approved = true and removed_at is null and tracking_started_at is not null;
  select count(*) into v_frozen from public.cod_season_freeze_status f
   join public.clans c on c.tag=f.clan_tag
   where f.season_key=p_current_season_key and f.ok=true
     and c.approved=true and c.removed_at is null and c.tracking_started_at is not null;
  select count(*) into v_clan_rows from public.cod_season_clan_latest s
   join public.clans c on c.tag=s.clan_tag
   where s.season_key=p_current_season_key
     and c.approved=true and c.removed_at is null and c.tracking_started_at is not null;
  if v_total=0 or v_frozen<>v_total or v_clan_rows<>v_total then
    raise exception 'Season rollover blocked: % approved clans, % successful freezes, % final clan snapshots',
      v_total,v_frozen,v_clan_rows;
  end if;
  delete from public.cod_season_player_latest where season_key<>p_current_season_key;
  delete from public.cod_season_clan_latest where season_key<>p_current_season_key;
  delete from public.cod_season_freeze_status where season_key<>p_current_season_key;
  update public.cod_site_settings
    set season_start_at=p_boundary,season_end_at=p_next_end,season_key=p_next_key,updated_at=now()
    where id=1 and season_key=p_current_season_key;
  if not found then raise exception 'Season settings update failed; transaction rolled back'; end if;
  return jsonb_build_object('ok',true,'completed_season',p_current_season_key,
    'next_season',p_next_key,'approved_clans',v_total,'final_clan_snapshots',v_clan_rows);
end;
$$;
revoke all on function public.cod_finalize_season_rollover(text,timestamptz,timestamptz,text) from public,anon,authenticated;
grant execute on function public.cod_finalize_season_rollover(text,timestamptz,timestamptz,text) to service_role;
