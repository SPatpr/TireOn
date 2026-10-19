-- =============================================================
-- KÖTELEZŐ RENDSZÁM ÉS ALVÁZSZÁM
--
-- Alkalmazva: 2026-09-28 (Supabase MCP, migration: require_vehicle_identity)
--
-- Rendszám vagy alvázszám nélkül SEMMILYEN jármű nem hozható létre –
-- sem a mobilappból, sem a webes tömeges importból, sem közvetlen API-
-- hívással. (Korábban egy üres rendszámú, "" jármű is bekerült.)
--
-- MIÉRT TRIGGER, ÉS NEM CHECK MEGSZORÍTÁS?
-- A bevezetéskor 3 meglévő járműnek NINCS alvázszáma. Egy CHECK
-- megszorítás minden UPDATE-nél újra kiértékelődne – így ezeknél a
-- járműveknél a kilométeróra-mentés (ami a vehicles sort frissíti)
-- is elbukna. A trigger ezért csak azt ellenőrzi, ami ÚJ, vagy ami az
-- adott műveletben VÁLTOZIK:
--   • új jármű  → mindkettő kötelező
--   • módosítás → az adott mezőt kiüríteni nem lehet, de a már meglévő
--                 hiány nem blokkolja a többi mező frissítését
--
-- Egységes tárolás: a szóközök levágva, nagybetűsítve (tst-002 → TST-002).
--
-- Ellenőrizve (visszagörgetett tranzakcióban):
--   üres / csak szóköz rendszám → blokkolva
--   alvázszám nélkül            → blokkolva
--   mindkettővel                → sikeres, normalizálva
--   régi jármű km-frissítése    → továbbra is sikeres
--   rendszám kiürítése          → blokkolva
-- =============================================================

CREATE OR REPLACE FUNCTION public.require_vehicle_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $fn$
DECLARE
  v_plate_changed boolean;
  v_vin_changed   boolean;
BEGIN
  v_plate_changed := TG_OP = 'INSERT' OR NEW.plate_number IS DISTINCT FROM OLD.plate_number;
  v_vin_changed   := TG_OP = 'INSERT' OR NEW.vin_number   IS DISTINCT FROM OLD.vin_number;

  IF v_plate_changed THEN
    NEW.plate_number := NULLIF(upper(btrim(COALESCE(NEW.plate_number, ''))), '');
    IF NEW.plate_number IS NULL THEN
      RAISE EXCEPTION 'A rendszám megadása kötelező.';
    END IF;
  END IF;

  IF v_vin_changed THEN
    NEW.vin_number := NULLIF(upper(btrim(COALESCE(NEW.vin_number, ''))), '');
    IF NEW.vin_number IS NULL THEN
      RAISE EXCEPTION 'Az alvázszám megadása kötelező.';
    END IF;
  END IF;

  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_require_vehicle_identity ON public.vehicles;
CREATE TRIGGER trg_require_vehicle_identity
  BEFORE INSERT OR UPDATE ON public.vehicles
  FOR EACH ROW EXECUTE FUNCTION public.require_vehicle_identity();

REVOKE ALL ON FUNCTION public.require_vehicle_identity() FROM anon, authenticated, public;
