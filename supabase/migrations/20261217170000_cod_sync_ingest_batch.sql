create or replace function public.cod_sync_ingest_batch(p_items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_item jsonb;
  v_result jsonb;
  v_results jsonb := '[]'::jsonb;
  v_tag text;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 10 then
    raise exception 'Invalid COD sync batch: expected an array of at most 10 clans';
  end if;
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_tag := upper(trim(coalesce(v_item->>'p_clan_tag','')));
    begin
      v_result := public.cod_sync_ingest(
        v_item->>'p_clan_tag',
        v_item->>'p_season_key',
        v_item->'p_clan_profile',
        (v_item->>'p_donated')::bigint,
        (v_item->>'p_received')::bigint,
        (v_item->>'p_member_count')::integer,
        v_item->'p_player_rows',
        coalesce((v_item->>'p_dry_run')::boolean,false)
      );
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'clan_tag',v_tag,'ok',coalesce((v_result->>'ok')::boolean,false),'ingest',v_result
      ));
    exception when others then
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'clan_tag',v_tag,'ok',false,'error','Clan ingestion failed','detail',left(sqlerrm,500)
      ));
    end;
  end loop;
  return v_results;
end;
$$;
revoke all on function public.cod_sync_ingest_batch(jsonb) from public, anon, authenticated;
grant execute on function public.cod_sync_ingest_batch(jsonb) to service_role;
