-- Capture a member's donation counters on first roster observation and archive them on Leave.
-- Rejoining creates a new active session; prior archived Leave sessions remain unchanged.
do $cod$
declare
  v_def text;
  v_old text;
begin
  select pg_get_functiondef('public.cod_sync_ingest(text,text,jsonb,bigint,bigint,integer,jsonb,boolean)'::regprocedure)
    into v_def;

  v_old := $old$town_hall_level integer, donations bigint, donations_received bigint,
    last_seen_at timestamptz, joined_at timestamptz
  ) on commit drop;$old$;
  if position(v_old in v_def)=0 then raise exception 'Could not locate COD ingest temp table definition'; end if;
  v_def := replace(v_def,v_old,$new$town_hall_level integer, donations bigint, donations_received bigint,
    last_seen_at timestamptz, joined_at timestamptz,
    donations_at_join bigint, received_at_join bigint
  ) on commit drop;$new$);

  v_old := $old$v_now, coalesce(cm.joined_at,v_now)
  from jsonb_to_recordset(p_player_rows) as x($old$;
  if position(v_old in v_def)=0 then raise exception 'Could not locate COD ingest baseline select'; end if;
  v_def := replace(v_def,v_old,$new$v_now, coalesce(cm.joined_at,v_now),
         coalesce(cm.donations_at_join,greatest(0,coalesce(x.donations,0))),
         coalesce(cm.received_at_join,greatest(0,coalesce(x.donations_received,0)))
  from jsonb_to_recordset(p_player_rows) as x($new$);

  v_old := $old$or o.donations is distinct from n.donations or o.donations_received is distinct from n.donations_received
  ) or exists ($old$;
  if position(v_old in v_def)=0 then raise exception 'Could not locate COD roster-change predicate'; end if;
  v_def := replace(v_def,v_old,$new$or o.donations is distinct from n.donations or o.donations_received is distinct from n.donations_received
       or o.donations_at_join is null or o.received_at_join is null
  ) or exists ($new$);

  v_old := $old$donations_at_leave,received_at_leave,left_at
    )
    select o.clan_tag,o.player_tag,o.player_name,o.exp_level,o.town_hall_level,
           o.donations,o.donations_received,v_now$old$;
  if position(v_old in v_def)=0 then raise exception 'Could not locate COD departed archive insert'; end if;
  v_def := replace(v_def,v_old,$new$donations_at_leave,received_at_leave,left_at,donations_at_join,received_at_join
    )
    select o.clan_tag,o.player_tag,o.player_name,o.exp_level,o.town_hall_level,
           o.donations,o.donations_received,v_now,
           coalesce(o.donations_at_join,o.donations),coalesce(o.received_at_join,o.donations_received)$new$);

  v_old := $old$donations,donations_received,last_seen_at,joined_at
      )
      select clan_tag,player_tag,player_name,exp_level,town_hall_level,
             donations,donations_received,v_now,joined_at from cod_ingest_rows
      on conflict(clan_tag,player_tag) do update set$old$;
  if position(v_old in v_def)=0 then raise exception 'Could not locate COD active roster upsert'; end if;
  v_def := replace(v_def,v_old,$new$donations,donations_received,last_seen_at,joined_at,donations_at_join,received_at_join
      )
      select clan_tag,player_tag,player_name,exp_level,town_hall_level,
             donations,donations_received,v_now,joined_at,donations_at_join,received_at_join from cod_ingest_rows
      on conflict(clan_tag,player_tag) do update set$new$);

  v_old := $old$donations_received=excluded.donations_received,last_seen_at=excluded.last_seen_at;$old$;
  if position(v_old in v_def)=0 then raise exception 'Could not locate COD active roster upsert update'; end if;
  v_def := replace(v_def,v_old,$new$donations_received=excluded.donations_received,last_seen_at=excluded.last_seen_at,
        donations_at_join=coalesce(cod_current_members.donations_at_join,excluded.donations_at_join),
        received_at_join=coalesce(cod_current_members.received_at_join,excluded.received_at_join);$new$);

  execute v_def;
end
$cod$;

create or replace function public.cod_departed_totals(p_clan_tags text[] default null)
returns table(clan_tag text,donated bigint,received bigint,player_count bigint)
language sql stable set search_path=public as $function$
  select d.clan_tag,
    coalesce(sum(greatest(coalesce(d.donations_at_leave,0)-coalesce(d.donations_at_join,0),0)),0)::bigint,
    coalesce(sum(greatest(coalesce(d.received_at_leave,0)-coalesce(d.received_at_join,0),0)),0)::bigint,
    count(*) filter(where greatest(coalesce(d.donations_at_leave,0)-coalesce(d.donations_at_join,0),0)>0)::bigint
  from public.cod_departed_members d
  where p_clan_tags is null or d.clan_tag=any(p_clan_tags)
  group by d.clan_tag;
$function$;
