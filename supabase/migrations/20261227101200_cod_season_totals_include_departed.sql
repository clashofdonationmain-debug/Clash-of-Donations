-- Season totals include current active member counters plus departed members' season delta.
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
  ),
  departed AS (
    SELECT d.clan_tag,d.donated,d.received
    FROM public.cod_departed_totals(NULL) d
  )
  SELECT c.tag,
    (coalesce(a.donated,0)+coalesce(d.donated,0))::bigint AS donated,
    (coalesce(a.received,0)+coalesce(d.received,0))::bigint AS received
  FROM public.clans c
  LEFT JOIN active a ON a.clan_tag=c.tag
  LEFT JOIN departed d ON d.clan_tag=c.tag
  WHERE c.approved=true
    AND c.removed_at IS NULL
    AND c.tracking_started_at IS NOT NULL;
$function$

