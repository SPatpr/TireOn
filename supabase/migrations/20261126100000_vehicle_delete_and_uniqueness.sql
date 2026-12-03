-- =============================================================
-- JÁRMŰ TÖRLÉSE ADATVESZTÉS NÉLKÜL (FIX-62) + EGYEDISÉG (FIX-59, FIX-60)
--
-- FIX-62 (user döntése 2026-11-26, „A”): jármű törlésekor
--   • a felszerelt abroncsok RAKTÁRBA kerülnek (stock_out előzménysorral),
--   • a gumi-előzmény és a jármű mérései MEGMARADNAK (vehicle_id → NULL),
--   • a sofőr-hozzárendelések törlődnek (mint eddig).
--   Hosszú távú cél az archiválás (tesztlap FIX-93).
--   A jármű nélküli mérés/előzmény sorokat a cégvezetés látja (raktár-jog),
--   és csak a SAJÁT cégéét – a tire_history raktári ágán eddig hiányzott a
--   cég-szűrés (más cég raktári előzménye is látszott).
--
-- FIX-60: rendszám cégen belül egyedi; kis/nagybetű, szóköz és kötőjel nem
--   számít („TST-TR2” = „tst tr2” = „TSTTR2”). Más cég felveheti ugyanazt.
-- FIX-59: sorozatszám cégen belül egyedi, MINDEN abroncsra (selejtezett is),
--   ugyanazzal a normalizálással. Sorozatszám nélküli abroncs megengedett.
--
-- Előfeltétel élesben: a TST-SN31 duplikátum (id 119, „TST Dup”) törlése
-- (a user engedélyezte 2026-11-26); ha maradt ütközés, a migráció érthető
-- hibával megáll.
-- =============================================================

-- ── FIX-62: idegen kulcsok ───────────────────────────────────
ALTER TABLE public.tires DROP CONSTRAINT tires_vehicle_id_fkey,
  ADD CONSTRAINT tires_vehicle_id_fkey FOREIGN KEY (vehicle_id)
    REFERENCES public.vehicles(id) ON DELETE SET NULL;

ALTER TABLE public.inspections DROP CONSTRAINT inspections_vehicle_id_fkey,
  ADD CONSTRAINT inspections_vehicle_id_fkey FOREIGN KEY (vehicle_id)
    REFERENCES public.vehicles(id) ON DELETE SET NULL;

ALTER TABLE public.tire_history DROP CONSTRAINT tire_history_vehicle_id_fkey,
  ADD CONSTRAINT tire_history_vehicle_id_fkey FOREIGN KEY (vehicle_id)
    REFERENCES public.vehicles(id) ON DELETE SET NULL;

-- ── FIX-62: törlés előtt a gumik raktárba ────────────────────
-- A jármű törlését a vehicles_delete_admin RLS engedélyezi (admin+, saját cég);
-- a trigger SECURITY DEFINER, hogy a gumik mozgatása ugyanabban a lépésben,
-- a hívó jogaitól függetlenül végigmenjen.
CREATE OR REPLACE FUNCTION public.unmount_tires_before_vehicle_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  INSERT INTO tire_history (tire_id, vehicle_id, action, old_position,
                            odometer_at_event, tire_total_km_at_event, performed_by, notes)
  SELECT t.id, OLD.id, 'stock_out', t.position,
         OLD.current_km, t.accumulated_mileage, auth.uid(),
         'Jármű törlése miatt raktárba (' || COALESCE(OLD.plate_number, '?') || ')'
  FROM tires t
  WHERE t.vehicle_id = OLD.id;

  UPDATE tires
  SET vehicle_id = NULL, position = NULL, status = 'stored'
  WHERE vehicle_id = OLD.id;

  RETURN OLD;
END;
$fn$;

REVOKE ALL ON FUNCTION public.unmount_tires_before_vehicle_delete() FROM anon, authenticated, public;

DROP TRIGGER IF EXISTS trg_unmount_tires_before_vehicle_delete ON public.vehicles;
CREATE TRIGGER trg_unmount_tires_before_vehicle_delete
  BEFORE DELETE ON public.vehicles
  FOR EACH ROW EXECUTE FUNCTION public.unmount_tires_before_vehicle_delete();

-- ── FIX-62: a jármű nélküli sorok láthatósága (saját cég, raktár-jog) ──
DROP POLICY IF EXISTS inspections_select_scope ON public.inspections;
CREATE POLICY inspections_select_scope ON public.inspections
  FOR SELECT USING (
    CASE
      WHEN vehicle_id IS NULL THEN
        public.can_view_warehouse()
        AND EXISTS (SELECT 1 FROM tires t
                    WHERE t.id = inspections.tire_id
                      AND t.company_id = public.current_company_id())
      ELSE public.can_see_vehicle(vehicle_id)
    END
  );

DROP POLICY IF EXISTS tire_history_select_scope ON public.tire_history;
CREATE POLICY tire_history_select_scope ON public.tire_history
  FOR SELECT USING (
    CASE
      WHEN vehicle_id IS NULL THEN
        public.can_view_warehouse()
        AND EXISTS (SELECT 1 FROM tires t
                    WHERE t.id = tire_history.tire_id
                      AND t.company_id = public.current_company_id())
      ELSE public.can_see_vehicle(vehicle_id)
    END
  );

-- ── FIX-60 / FIX-59: egyediség ───────────────────────────────
DO $chk$
DECLARE
  v_plates  text;
  v_serials text;
BEGIN
  SELECT string_agg(DISTINCT plate_number, ', ') INTO v_plates
  FROM (
    SELECT plate_number,
           count(*) OVER (PARTITION BY company_id,
                          upper(regexp_replace(plate_number, '[[:space:]-]', '', 'g'))) AS n
    FROM vehicles WHERE plate_number IS NOT NULL
  ) x WHERE n > 1;

  SELECT string_agg(DISTINCT serial_number, ', ') INTO v_serials
  FROM (
    SELECT serial_number,
           count(*) OVER (PARTITION BY company_id,
                          upper(regexp_replace(serial_number, '[[:space:]-]', '', 'g'))) AS n
    FROM tires WHERE serial_number IS NOT NULL AND btrim(serial_number) <> ''
  ) x WHERE n > 1;

  IF v_plates IS NOT NULL OR v_serials IS NOT NULL THEN
    RAISE EXCEPTION 'Előbb a duplikátumokat kell rendezni. Rendszám: % | Sorozatszám: %',
      COALESCE(v_plates, '–'), COALESCE(v_serials, '–');
  END IF;
END
$chk$;

CREATE UNIQUE INDEX vehicles_company_plate_uniq
  ON public.vehicles (company_id, upper(regexp_replace(plate_number, '[[:space:]-]', '', 'g')))
  WHERE plate_number IS NOT NULL;

CREATE UNIQUE INDEX tires_company_serial_uniq
  ON public.tires (company_id, upper(regexp_replace(serial_number, '[[:space:]-]', '', 'g')))
  WHERE serial_number IS NOT NULL AND btrim(serial_number) <> '';
