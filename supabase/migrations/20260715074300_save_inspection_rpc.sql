-- =============================================================
-- ÚJ MÉRÉS (Tire Inspection Workflow) – atomikus mentő RPC
--
-- A sofőrök RLS szerint NEM UPDATE-elhetik közvetlenül a tires táblát
-- (csak owner/admin/manager). Ez a SECURITY DEFINER függvény kontrollált
-- módon, EGY tranzakcióban végzi a teljes mérés-mentést:
--   1) vehicles.current_km frissítése (odométer)
--   2) az érintett tires current_bar / current_mm / last_inspection_date
--   3) inspections napló-sor kerekenként (ki, mikor, milyen km-nél, mit mért)
--
-- Biztonság (a definer-jog ellenére szigorú kapuk):
--   • a jármű a hívó cégéhez tartozik
--   • a hívó VAGY a cégvezetés tagja, VAGY a járműhöz rendelt sofőr
--   • szerveroldali irreális-adat védelem (nyomás/profil/odométer)
--   • az odométer nem csökkenhet (a futásteljesítmény-számításhoz)
-- =============================================================

CREATE OR REPLACE FUNCTION public.save_inspection(
  p_vehicle_id   integer,
  p_odometer     integer,
  p_measurements jsonb   -- [{ "position": "FL", "bar": "8.2", "mm": "9" }, ...]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_company  integer;
  v_role     user_role;
  v_prev_km  integer;
  m          jsonb;
  v_pos      text;
  v_bar      numeric;
  v_mm       numeric;
  v_tire_id  integer;
  v_saved    integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Nem vagy bejelentkezve!';
  END IF;

  SELECT company_id, role INTO v_company, v_role FROM profiles WHERE id = v_uid;
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Nincs cég rendelve a fiókhoz!';
  END IF;

  -- A jármű a hívó cégéhez tartozzon, és kérjük ki az előző km-állást
  SELECT current_km INTO v_prev_km
  FROM vehicles WHERE id = p_vehicle_id AND company_id = v_company;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A jármű nem a saját cégedhez tartozik!';
  END IF;

  -- Jogosultság: cégvezetés VAGY a járműhöz rendelt sofőr
  IF v_role NOT IN ('owner','admin','manager')
     AND NOT EXISTS (
       SELECT 1 FROM driver_vehicles
       WHERE vehicle_id = p_vehicle_id AND profile_id = v_uid
     ) THEN
    RAISE EXCEPTION 'Nincs jogosultságod ehhez a járműhöz!';
  END IF;

  -- Odométer: kötelező, reális, és nem csökkenhet
  IF p_odometer IS NULL THEN
    RAISE EXCEPTION 'A kilométeróra-állás megadása kötelező!';
  END IF;
  IF p_odometer < 0 OR p_odometer > 5000000 THEN
    RAISE EXCEPTION 'Irreális kilométeróra-állás: %', p_odometer;
  END IF;
  IF v_prev_km IS NOT NULL AND p_odometer < v_prev_km THEN
    RAISE EXCEPTION 'A kilométeróra nem lehet kevesebb a korábbinál (% km)!', v_prev_km;
  END IF;

  UPDATE vehicles SET current_km = p_odometer WHERE id = p_vehicle_id;

  -- Kerekenkénti mérés
  FOR m IN SELECT jsonb_array_elements(COALESCE(p_measurements, '[]'::jsonb))
  LOOP
    v_pos := m->>'position';
    v_bar := NULLIF(btrim(m->>'bar'), '')::numeric;
    v_mm  := NULLIF(btrim(m->>'mm'),  '')::numeric;

    -- Legalább az egyik érték kell, különben kihagyjuk
    IF v_bar IS NULL AND v_mm IS NULL THEN
      CONTINUE;
    END IF;

    -- Irreális-adat védelem (szerveroldali, megkerülhetetlen)
    IF v_bar IS NOT NULL AND (v_bar < 0 OR v_bar > 15) THEN
      RAISE EXCEPTION 'Irreális guminyomás (% bar) a(z) % pozíción!', v_bar, v_pos;
    END IF;
    IF v_mm IS NOT NULL AND (v_mm < 0 OR v_mm > 30) THEN
      RAISE EXCEPTION 'Irreális profilmélység (% mm) a(z) % pozíción!', v_mm, v_pos;
    END IF;

    -- A pozícióhoz tartozó FELSZERELT gumi
    SELECT id INTO v_tire_id
    FROM tires
    WHERE vehicle_id = p_vehicle_id AND position = v_pos AND status = 'mounted';
    IF v_tire_id IS NULL THEN
      CONTINUE; -- nincs ott felszerelt gumi → kihagyjuk
    END IF;

    UPDATE tires
    SET current_bar          = COALESCE(v_bar, current_bar),
        current_mm           = COALESCE(v_mm, current_mm),
        last_inspection_date = now()
    WHERE id = v_tire_id;

    INSERT INTO inspections (
      tire_id, vehicle_id, user_id,
      measured_pressure_bar, measured_tread_depth_mm,
      odometer_at_inspection, has_damage, measured_at
    ) VALUES (
      v_tire_id, p_vehicle_id, v_uid,
      v_bar, v_mm, p_odometer, false, now()
    );

    v_saved := v_saved + 1;
  END LOOP;

  RETURN jsonb_build_object('saved', v_saved, 'odometer', p_odometer);
END;
$$;

REVOKE ALL ON FUNCTION public.save_inspection(integer, integer, jsonb) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.save_inspection(integer, integer, jsonb) TO authenticated;
