-- Confirm a member departure across two successful roster observations.
-- This prevents one incomplete/stale Supercell roster response from creating
-- a false Minus Donation record and removing the member from the live roster.
CREATE TABLE IF NOT EXISTS public.cod_roster_missing_observations (
  clan_tag text NOT NULL,
  player_tag text NOT NULL,
  first_missing_at timestamptz NOT NULL,
  last_missing_at timestamptz NOT NULL,
  missing_count integer NOT NULL DEFAULT 1,
  PRIMARY KEY (clan_tag, player_tag)
);

REVOKE ALL ON TABLE public.cod_roster_missing_observations FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.cod_roster_missing_observations TO service_role;

CREATE OR REPLACE FUNCTION public.cod_confirm_departure_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  v_missing_count integer;
BEGIN
  INSERT INTO public.cod_roster_missing_observations
    (clan_tag, player_tag, first_missing_at, last_missing_at, missing_count)
  VALUES
    (NEW.clan_tag, NEW.player_tag, NEW.left_at, NEW.left_at, 1)
  ON CONFLICT (clan_tag, player_tag) DO UPDATE
    SET missing_count = CASE
          WHEN EXCLUDED.last_missing_at >= cod_roster_missing_observations.last_missing_at + interval '2 minutes'
            THEN cod_roster_missing_observations.missing_count + 1
          ELSE cod_roster_missing_observations.missing_count
        END,
        last_missing_at = CASE
          WHEN EXCLUDED.last_missing_at >= cod_roster_missing_observations.last_missing_at + interval '2 minutes'
            THEN EXCLUDED.last_missing_at
          ELSE cod_roster_missing_observations.last_missing_at
        END
  RETURNING missing_count INTO v_missing_count;

  IF v_missing_count < 2 THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.cod_confirm_departure_before_current_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  v_missing_count integer;
BEGIN
  SELECT missing_count INTO v_missing_count
  FROM public.cod_roster_missing_observations
  WHERE clan_tag = OLD.clan_tag AND player_tag = OLD.player_tag;

  IF v_missing_count = 1 THEN
    RETURN NULL;
  END IF;

  IF v_missing_count >= 2 THEN
    DELETE FROM public.cod_roster_missing_observations
    WHERE clan_tag = OLD.clan_tag AND player_tag = OLD.player_tag;
  END IF;
  RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION public.cod_clear_rejoined_member_observation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  DELETE FROM public.cod_roster_missing_observations
  WHERE clan_tag = NEW.clan_tag AND player_tag = NEW.player_tag;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cod_confirm_departure_before_insert_trg ON public.cod_departed_members;
CREATE TRIGGER cod_confirm_departure_before_insert_trg
BEFORE INSERT ON public.cod_departed_members
FOR EACH ROW EXECUTE FUNCTION public.cod_confirm_departure_before_insert();

DROP TRIGGER IF EXISTS cod_confirm_departure_before_current_delete_trg ON public.cod_current_members;
CREATE TRIGGER cod_confirm_departure_before_current_delete_trg
BEFORE DELETE ON public.cod_current_members
FOR EACH ROW EXECUTE FUNCTION public.cod_confirm_departure_before_current_delete();

DROP TRIGGER IF EXISTS cod_clear_rejoined_member_observation_trg ON public.cod_current_members;
CREATE TRIGGER cod_clear_rejoined_member_observation_trg
AFTER INSERT OR UPDATE ON public.cod_current_members
FOR EACH ROW EXECUTE FUNCTION public.cod_clear_rejoined_member_observation();
