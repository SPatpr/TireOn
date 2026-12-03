-- =============================================================
-- SAJÁT TENGELYKIOSZTÁS – tengelyenkénti kerékleíró
--
-- Alkalmazva: 2026-09-18 (Supabase MCP, migration: vehicles_axle_config)
--
-- Eddig a kerékelrendezés két külön oszlopból állt össze (axle_count +
-- twin_wheels), ami CSAK egyforma tengelyeket tudott leírni. A valóságban
-- egy pótkocsin keveredhet: pl. az 1. tengely ikerkerekes, a 2. egyes.
--
-- Az axle_config egy TÖMB, tengelyenként egy elemmel:
--   [{"wheels_per_side": 2}, {"wheels_per_side": 1}]
--
-- EZ AZ IGAZSÁGFORRÁS. Az axle_count és a twin_wheels megmarad, de
-- MÁSODLAGOS: a trg_sync_axle_config trigger tartja szinkronban belőle.
-- Így a meglévő lekérdezések (webes szűrők, kezdőlap) változtatás nélkül
-- működnek, és a két ábrázolás soha nem tud elcsúszni egymástól.
--
-- A tervrajz ugyanebből a leíróból generálódik:
--   apps/mobile/src/screens/tires/components/TrailerBlueprint.jsx
--     → normalizeAxleConfig() → getTrailerLayout()
-- A konfigurátor előnézete UGYANEZT a függvényt hívja, ezért amit a
-- felhasználó összerak, pontosan azt kapja az abroncs-kezelőben is.
-- =============================================================

ALTER TABLE public.vehicles
  ADD COLUMN IF NOT EXISTS axle_config jsonb;

-- A tervrajz 5 tengelyig tud értelmesen rajzolni (a 450×800 viewBoxban)
ALTER TABLE public.vehicles DROP CONSTRAINT IF EXISTS vehicles_axle_count_check;
ALTER TABLE public.vehicles ADD CONSTRAINT vehicles_axle_count_check
  CHECK (axle_count IS NULL OR (axle_count >= 1 AND axle_count <= 5));

-- ── Visszatöltés a meglévő két oszlopból ────────────────────
UPDATE public.vehicles v
SET axle_config = sub.cfg
FROM (
  SELECT x.id,
         jsonb_agg(jsonb_build_object('wheels_per_side',
                   CASE WHEN x.twin_wheels THEN 2 ELSE 1 END)) AS cfg
  FROM (
    SELECT v2.id, v2.twin_wheels, generate_series(1, v2.axle_count) AS i
    FROM public.vehicles v2
    WHERE v2.axle_config IS NULL
      AND v2.type::text LIKE 'trailer%'
      AND v2.axle_count IS NOT NULL
  ) x
  GROUP BY x.id
) sub
WHERE v.id = sub.id;

-- ── Ellenőrzés + a származtatott oszlopok szinkronban tartása ─
CREATE OR REPLACE FUNCTION public.sync_axle_config()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $fn$
DECLARE
  v_len  integer;
  v_elem jsonb;
  v_wps  integer;
BEGIN
  -- Kamionnál nincs értelmezve (fix 2 tengely, 6 kerék)
  IF NEW.type IS DISTINCT FROM 'truck'::vehicle_type AND NEW.axle_config IS NOT NULL THEN

    IF jsonb_typeof(NEW.axle_config) <> 'array' THEN
      RAISE EXCEPTION 'A tengelykiosztásnak tömbnek kell lennie!';
    END IF;

    v_len := jsonb_array_length(NEW.axle_config);
    IF v_len < 1 OR v_len > 5 THEN
      RAISE EXCEPTION 'A tengelyek száma 1 és 5 között lehet (megadva: %).', v_len;
    END IF;

    FOR v_elem IN SELECT * FROM jsonb_array_elements(NEW.axle_config) LOOP
      v_wps := (v_elem->>'wheels_per_side')::integer;
      IF v_wps IS NULL OR v_wps NOT IN (1, 2) THEN
        RAISE EXCEPTION 'Tengelyenként 1 vagy 2 kerék lehet oldalanként (megadva: %).',
                        COALESCE(v_elem->>'wheels_per_side', 'semmi');
      END IF;
    END LOOP;

    -- A származtatott oszlopok MINDIG a leíróból jönnek
    NEW.axle_count  := v_len;
    NEW.twin_wheels := EXISTS (
      SELECT 1 FROM jsonb_array_elements(NEW.axle_config) e
      WHERE (e->>'wheels_per_side')::integer = 2
    );
  END IF;

  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_sync_axle_config ON public.vehicles;
CREATE TRIGGER trg_sync_axle_config
  BEFORE INSERT OR UPDATE OF axle_config, type ON public.vehicles
  FOR EACH ROW EXECUTE FUNCTION public.sync_axle_config();

COMMENT ON COLUMN public.vehicles.axle_config IS
  'Tengelyenkénti kerékkiosztás, pl. [{"wheels_per_side":2},{"wheels_per_side":1}]. Ez az igazságforrás; az axle_count és a twin_wheels ebből származik.';
