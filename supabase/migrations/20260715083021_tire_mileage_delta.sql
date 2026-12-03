-- =============================================================
-- DELTA-ELOSZTÓ (Delta Distribution) – gumi futásteljesítmény-számítás
--
-- Amikor egy jármű kilométeróra-állása (vehicles.current_km) NŐ, a
-- rendszer automatikusan hozzáadja a megtett km-t (delta) a járműre
-- JELENLEG felszerelt összes gumi accumulated_mileage mezőjéhez.
--
-- Backend-szintű automatizmus (AFTER UPDATE trigger) → a frontendnek
-- CSAK a vehicles.current_km-et kell frissítenie (ezt a save_inspection
-- RPC amúgy is így teszi), semmilyen kliens-oldali km-számítás nem kell.
--
-- Megjegyzés: a mi oszlopunk neve `current_km` (nem `odometer`).
-- =============================================================

-- 1) A futásteljesítmény-oszlop (INTEGER, alapértelmezett 0)
ALTER TABLE public.tires
  ADD COLUMN IF NOT EXISTS accumulated_mileage integer NOT NULL DEFAULT 0;

-- 2) A "motor": a delta kiszámítása és szétosztása
CREATE OR REPLACE FUNCTION public.distribute_odometer_delta()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_delta integer;
BEGIN
  -- Edge case: nincs korábbi km-állás → nincs mihez viszonyítani
  IF OLD.current_km IS NULL OR NEW.current_km IS NULL THEN
    RETURN NEW;
  END IF;

  v_delta := NEW.current_km - OLD.current_km;

  -- Edge case: 0 vagy negatív delta (elgépelés, korrekció) → kilépés,
  -- hogy soha ne csökkentsük / ne rontsuk el a futásteljesítményt
  IF v_delta <= 0 THEN
    RETURN NEW;
  END IF;

  -- A deltát a járműre JELENLEG FELSZERELT gumikhoz adjuk hozzá
  UPDATE public.tires
  SET accumulated_mileage = COALESCE(accumulated_mileage, 0) + v_delta
  WHERE vehicle_id = NEW.id
    AND status = 'mounted';

  RETURN NEW;
END;
$$;

-- Trigger-függvény ne legyen közvetlenül REST-en hívható (advisor)
REVOKE ALL ON FUNCTION public.distribute_odometer_delta() FROM anon, authenticated, public;

-- 3) A trigger: csak akkor, ha a current_km ténylegesen változott
DROP TRIGGER IF EXISTS trg_distribute_odometer_delta ON public.vehicles;
CREATE TRIGGER trg_distribute_odometer_delta
AFTER UPDATE OF current_km ON public.vehicles
FOR EACH ROW
WHEN (NEW.current_km IS DISTINCT FROM OLD.current_km)
EXECUTE FUNCTION public.distribute_odometer_delta();
