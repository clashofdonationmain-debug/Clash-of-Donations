-- COD Minus Donation is the donation delta earned during each membership session.
-- Existing departed rows have no join-time counter, so they are left unscored rather than guessed.
ALTER TABLE public.cod_current_members
  ADD COLUMN IF NOT EXISTS donations_at_join bigint,
  ADD COLUMN IF NOT EXISTS received_at_join bigint;

ALTER TABLE public.cod_departed_members
  ADD COLUMN IF NOT EXISTS donations_at_join bigint,
  ADD COLUMN IF NOT EXISTS received_at_join bigint;

UPDATE public.cod_current_members
SET donations_at_join = GREATEST(COALESCE(donations,0),0),
    received_at_join = GREATEST(COALESCE(donations_received,0),0)
WHERE donations_at_join IS NULL OR received_at_join IS NULL;

CREATE OR REPLACE FUNCTION public.cod_set_join_donation_baseline()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.donations_at_join IS NULL THEN
    NEW.donations_at_join := GREATEST(COALESCE(NEW.donations,0),0);
  END IF;
  IF NEW.received_at_join IS NULL THEN
    NEW.received_at_join := GREATEST(COALESCE(NEW.donations_received,0),0);
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS cod_current_members_join_baseline ON public.cod_current_members;
CREATE TRIGGER cod_current_members_join_baseline
BEFORE INSERT ON public.cod_current_members
FOR EACH ROW EXECUTE FUNCTION public.cod_set_join_donation_baseline();

CREATE OR REPLACE FUNCTION public.cod_capture_departed_join_baseline()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_donated bigint;
  v_received bigint;
BEGIN
  SELECT
    COALESCE(cm.donations_at_join, cm.donations, 0),
    COALESCE(cm.received_at_join, cm.donations_received, 0)
  INTO v_donated, v_received
  FROM public.cod_current_members cm
  WHERE cm.clan_tag = NEW.clan_tag
    AND cm.player_tag = NEW.player_tag;

  IF FOUND THEN
    NEW.donations_at_join := GREATEST(COALESCE(v_donated,0),0);
    NEW.received_at_join := GREATEST(COALESCE(v_received,0),0);
  ELSE
    NEW.donations_at_join := GREATEST(COALESCE(NEW.donations_at_leave,0),0);
    NEW.received_at_join := GREATEST(COALESCE(NEW.received_at_leave,0),0);
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS cod_departed_members_join_baseline ON public.cod_departed_members;
CREATE TRIGGER cod_departed_members_join_baseline
BEFORE INSERT ON public.cod_departed_members
FOR EACH ROW EXECUTE FUNCTION public.cod_capture_departed_join_baseline();

CREATE OR REPLACE FUNCTION public.cod_departed_totals(p_clan_tags text[] DEFAULT NULL::text[])
RETURNS TABLE(clan_tag text, donated bigint, received bigint, player_count bigint)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  SELECT
    d.clan_tag,
    COALESCE(SUM(GREATEST(COALESCE(d.donations_at_leave,0) - COALESCE(d.donations_at_join,d.donations_at_leave,0),0)),0)::bigint AS donated,
    COALESCE(SUM(GREATEST(COALESCE(d.received_at_leave,0) - COALESCE(d.received_at_join,d.received_at_leave,0),0)),0)::bigint AS received,
    COUNT(*) FILTER (
      WHERE GREATEST(COALESCE(d.donations_at_leave,0) - COALESCE(d.donations_at_join,d.donations_at_leave,0),0) > 0
    )::bigint AS player_count
  FROM public.cod_departed_members d
  WHERE p_clan_tags IS NULL OR d.clan_tag = ANY(p_clan_tags)
  GROUP BY d.clan_tag;
$function$;
