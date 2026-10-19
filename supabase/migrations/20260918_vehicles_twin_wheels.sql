-- =============================================================
-- IKERKERÉK (dupla kerék) jelző a pótkocsikhoz
--
-- Alkalmazva: 2026-09-18 (Supabase MCP, migration: vehicles_twin_wheels)
--
-- Eddig a pótkocsi kerékszámát KIZÁRÓLAG a tengelyszám határozta meg
-- (tengelyenként 2 kerék). A valóságban viszont egy 1 tengelyes pótkocsi
-- is lehet ikerkerekes, azaz oldalanként 2 keréktárcsával – összesen 4.
--
-- MIÉRT KÜLÖN OSZLOP, ÉS NEM ÚJ vehicle_type ENUM-ÉRTÉK?
-- A kerékelrendezés két FÜGGETLEN dimenzió (hány tengely × hány kerék
-- tengelyenként), és ezek szorzatát enum-értékekbe kódolni kombinatorikus
-- robbanás lenne: 1/2/3 tengely × egyes/iker = 6 típus, és minden további
-- jellemzővel (pl. emelhető tengely) megduplázódna.
--
-- A tervrajz ebből a két mezőből generálódik:
--   apps/mobile/src/screens/tires/components/TrailerBlueprint.jsx
--     → getTrailerLayout(axleCount, twinWheels)
-- =============================================================

ALTER TABLE public.vehicles
  ADD COLUMN IF NOT EXISTS twin_wheels boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.vehicles.twin_wheels IS
  'Ikerkerék: tengelyenként 2-2 kerék oldalanként (összesen 4/tengely). Csak pótkocsinál értelmezett.';
