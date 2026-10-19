-- =============================================================
-- SÉRÜLÉS-ESEMÉNY NAPLÓZÁSA (audit-javítás)
--
-- Probléma: a get_fleet_analytics "Leggyakoribb sérülési pontok" a
-- tire_history.action='damage_reported' (new_position-nel) eseményeket
-- számolja, de a frontend SOHA nem írt ilyet (az updateTireData csak a
-- tires.has_damage mezőt állította) → a statisztika örökké üres maradt.
--
-- Megoldás (backend-vezérelt, a projekt filozófiája szerint): amikor egy
-- FELSZERELT gumi has_damage mezője false→true-ra vált, automatikusan
-- naplózunk egy 'damage_reported' eseményt a pozícióval. Csak ÁTMENETKOR
-- (nincs duplázás), és nincs szükség semmilyen kliens-oldali változtatásra.
-- =============================================================

CREATE OR REPLACE FUNCTION public.log_tire_damage_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_damage boolean;
BEGIN
  -- Csak felszerelt, pozícióval rendelkező gumira releváns a "sérülési pont"
  IF NEW.vehicle_id IS NULL OR NEW.position IS NULL THEN
    RETURN NEW;
  END IF;

  -- Átmenet false/NULL → true?
  v_new_damage := NEW.has_damage IS TRUE
    AND (TG_OP = 'INSERT' OR OLD.has_damage IS DISTINCT FROM TRUE);

  IF v_new_damage THEN
    INSERT INTO tire_history (tire_id, vehicle_id, action, new_position, performed_by, notes)
    VALUES (NEW.id, NEW.vehicle_id, 'damage_reported', NEW.position,
            auth.uid(), 'Sérülés jelentve (automatikus napló)');
  END IF;

  RETURN NEW;
END;
$$;

-- Trigger-függvény ne legyen közvetlenül REST-en hívható (advisor)
REVOKE ALL ON FUNCTION public.log_tire_damage_event() FROM anon, authenticated, public;

DROP TRIGGER IF EXISTS trg_log_tire_damage_event ON public.tires;
CREATE TRIGGER trg_log_tire_damage_event
AFTER INSERT OR UPDATE OF has_damage ON public.tires
FOR EACH ROW EXECUTE FUNCTION public.log_tire_damage_event();
