-- Freeze clan identity with the five-minute pre-boundary snapshot and retain three completed months.
ALTER TABLE public.cod_season_clan_latest ADD COLUMN IF NOT EXISTS clan_name text, ADD COLUMN IF NOT EXISTS leader_name text, ADD COLUMN IF NOT EXISTS badge_url text;

-- Keep exactly the current completed season and its two predecessors at rollover.
-- This retains a rolling three-month archive without touching live player snapshots.
CREATE OR REPLACE FUNCTION public.cod_finalize_season_rollover(
  p_current_season_key text,
  p_boundary timestamp with time zone,
  p_next_end timestamp with time zone,
  p_next_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_total integer;
  v_frozen integer;
  v_clan_rows integer;
  v_retention_cutoff date;
begin
  if coalesce(trim(p_current_season_key),'')='' or p_boundary is null or p_next_end is null or p_next_key is null or p_next_end<=p_boundary then
    raise exception 'Invalid season rollover parameters';
  end if;
  perform 1 from public.cod_site_settings where id=1 and season_key=p_current_season_key and season_end_at<=now() for update;
  if not found then raise exception 'Season settings changed or the season has not ended'; end if;

  select count(*) into v_total from public.clans where approved=true and removed_at is null and tracking_started_at is not null;
  select count(*) into v_frozen from public.cod_season_freeze_status f join public.clans c on c.tag=f.clan_tag where f.season_key=p_current_season_key and f.ok=true and c.approved=true and c.removed_at is null and c.tracking_started_at is not null;
  select count(*) into v_clan_rows from public.cod_season_clan_latest s join public.clans c on c.tag=s.clan_tag where s.season_key=p_current_season_key and c.approved=true and c.removed_at is null and c.tracking_started_at is not null;
  if v_total=0 or v_frozen<>v_total or v_clan_rows<>v_total then
    raise exception 'Season rollover blocked: % approved clans, % successful freezes, % final clan snapshots',v_total,v_frozen,v_clan_rows;
  end if;

  -- The completed season key, not the next-month boundary, anchors the three-month window.
  v_retention_cutoff := (to_date(regexp_replace(p_current_season_key, '^COD[-_]', ''), 'YYYY-MM') - interval '2 months')::date;
  delete from public.cod_season_player_latest
   where season_key ~ '^COD[-_][0-9]{4}-[0-9]{2}$'
     and to_date(regexp_replace(season_key, '^COD[-_]', ''), 'YYYY-MM') < v_retention_cutoff;
  delete from public.cod_season_clan_latest
   where season_key ~ '^COD[-_][0-9]{4}-[0-9]{2}$'
     and to_date(regexp_replace(season_key, '^COD[-_]', ''), 'YYYY-MM') < v_retention_cutoff;
  delete from public.cod_season_freeze_status
   where season_key ~ '^COD[-_][0-9]{4}-[0-9]{2}$'
     and to_date(regexp_replace(season_key, '^COD[-_]', ''), 'YYYY-MM') < v_retention_cutoff;

  update public.cod_site_settings
     set season_start_at=p_boundary, season_end_at=p_next_end, season_key=p_next_key, updated_at=now()
   where id=1 and season_key=p_current_season_key;
  if not found then raise exception 'Season settings update failed; transaction rolled back'; end if;
  return jsonb_build_object('ok',true,'completed_season',p_current_season_key,'next_season',p_next_key,'approved_clans',v_total,'final_clan_snapshots',v_clan_rows,'retention_months',3);
end;
$function$;
