-- Clan Total Donation/Received must equal the sum of active members' current-season
-- Supercell counters. Join baselines are only for measuring post-join deltas in other periods.
CREATE OR REPLACE FUNCTION public.cod_season_clan_totals()
RETURNS TABLE(clan_tag text, donated bigint, received bigint)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  WITH active AS (
    SELECT cm.clan_tag,
      coalesce(sum(greatest(coalesce(cm.donations,0),0)),0)::bigint AS donated,
      coalesce(sum(greatest(coalesce(cm.donations_received,0),0)),0)::bigint AS received
    FROM public.cod_current_members cm
    WHERE cm.last_seen_at >= now()-interval '15 minutes'
      AND cm.last_seen_at <= now()+interval '1 minute'
    GROUP BY cm.clan_tag
  )
  SELECT c.tag,coalesce(a.donated,0)::bigint,coalesce(a.received,0)::bigint
  FROM public.clans c
  LEFT JOIN active a ON a.clan_tag=c.tag
  WHERE c.approved=true AND c.removed_at IS NULL AND c.tracking_started_at IS NOT NULL;
$function$;
