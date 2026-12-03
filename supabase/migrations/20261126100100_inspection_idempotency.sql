-- =============================================================
-- IDEMPOTENS MÉRÉS-MENTÉS (FIX-88)
--
-- Gond: ha a szerver már mentett, de a válasz elveszett (időtúllépés), az app
-- a mérést sorba tette és újraküldte → két mérés lett. A mérés ideje ilyenkor
-- a feltöltésé volt (now()), nem a rögzítésé.
--
-- Megoldás (user jóváhagyta 2026-11-26):
--   • a telefon minden méréshez egyedi azonosítót (p_client_id) küld; az
--     inspection_submissions tábla elsődleges kulcsa garantálja, hogy egy
--     azonosító egyszer kerül be – az ismételt beküldés az első eredményét
--     kapja vissza (duplicate: true), új sor nélkül;
--   • a mérés ideje a telefonon rögzített időpont (p_measured_at); jövőbeli
--     (elállított óra) vagy hiányzó érték esetén a szerver ideje;
--   • egy KÉSŐBB feltöltött RÉGEBBI mérés nem írja felül az abroncs aktuális
--     értékeit, ha közben frissebb mérés érkezett.
-- Régi app-verzió (azonosító nélkül) ugyanúgy működik, mint eddig.
--
-- Kiegészítés (FIX-49): inaktív felhasználó nem rögzíthet mérést.
-- =============================================================

CREATE TABLE IF NOT EXISTS public.inspection_submissions (
  client_id   uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  vehicle_id  integer REFERENCES public.vehicles(id) ON DELETE SET NULL,
  result      jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Csak a save_inspection (SECURITY DEFINER) írja/olvassa; kliensnek nincs köze hozzá
ALTER TABLE public.inspection_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inspection_submissions FROM anon, authenticated;

DROP FUNCTION IF EXISTS public.save_inspection(integer, integer, jsonb);

CREATE OR REPLACE FUNCTION public.save_inspection(
  p_vehicle_id   integer,
  p_odometer     integer,
  p_measurements jsonb,
  p_client_id    uuid DEFAULT NULL,
  p_measured_at  timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid      uuid := auth.uid();
  v_company  integer;
  v_role     user_role;
  v_status   text;
  v_prev_km  integer;
  m          jsonb;
  v_pos      text;
  v_bar      numeric;
  v_mm       numeric;
  v_tire_id  integer;
  v_saved    integer := 0;
  v_session  uuid := COALESCE(p_client_id, gen_random_uuid());
  v_at       timestamp;   -- UTC, mint a többi „without time zone” oszlop
  v_result   jsonb;
  v_prev     jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Nem vagy bejelentkezve!';
  END IF;

  SELECT company_id, role, status INTO v_company, v_role, v_status FROM profiles WHERE id = v_uid;
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Nincs cég rendelve a fiókhoz!';
  END IF;
  IF COALESCE(v_status, 'active') <> 'active' THEN
    RAISE EXCEPTION 'A fiókod inaktív, mérést nem rögzíthetsz.';
  END IF;

  -- Ismételt beküldés → az első eredménye, új sor nélkül
  IF p_client_id IS NOT NULL THEN
    SELECT result INTO v_prev FROM inspection_submissions
    WHERE client_id = p_client_id AND user_id = v_uid;
    IF FOUND THEN
      RETURN v_prev || jsonb_build_object('duplicate', true);
    END IF;
  END IF;

  SELECT current_km INTO v_prev_km
  FROM vehicles WHERE id = p_vehicle_id AND company_id = v_company;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A jármű nem a saját cégedhez tartozik!';
  END IF;

  IF v_role NOT IN ('owner','admin','manager')
     AND NOT EXISTS (
       SELECT 1 FROM driver_vehicles
       WHERE vehicle_id = p_vehicle_id AND profile_id = v_uid
     ) THEN
    RAISE EXCEPTION 'Nincs jogosultságod ehhez a járműhöz!';
  END IF;

  IF p_odometer IS NULL THEN
    RAISE EXCEPTION 'A kilométeróra-állás megadása kötelező!';
  END IF;
  IF p_odometer < 0 OR p_odometer > 5000000 THEN
    RAISE EXCEPTION 'Irreális kilométeróra-állás: %', p_odometer;
  END IF;
  IF v_prev_km IS NOT NULL AND p_odometer < v_prev_km THEN
    RAISE EXCEPTION 'A kilométeróra nem lehet kevesebb a korábbinál (% km)!', v_prev_km;
  END IF;

  -- A rögzítés ideje: a telefoné, de jövőbe (5 perc tűrés) nem mutathat
  v_at := (CASE WHEN p_measured_at IS NULL OR p_measured_at > now() + interval '5 minutes'
                THEN now() ELSE p_measured_at END) AT TIME ZONE 'UTC';

  -- Az azonosító lefoglalása ELŐRE: párhuzamos ismétlésnél a második itt
  -- megvárja az elsőt, és utána a ON CONFLICT miatt nem ír semmit.
  IF p_client_id IS NOT NULL THEN
    INSERT INTO inspection_submissions (client_id, user_id, vehicle_id, result)
    VALUES (p_client_id, v_uid, p_vehicle_id, '{}'::jsonb)
    ON CONFLICT (client_id) DO NOTHING;
    IF NOT FOUND THEN
      SELECT result INTO v_prev FROM inspection_submissions
      WHERE client_id = p_client_id AND user_id = v_uid;
      IF FOUND THEN
        RETURN v_prev || jsonb_build_object('duplicate', true);
      END IF;
      -- más felhasználó azonosítója (gyakorlatilag lehetetlen) → új session
      v_session := gen_random_uuid();
    END IF;
  END IF;

  UPDATE vehicles SET current_km = p_odometer WHERE id = p_vehicle_id;

  FOR m IN SELECT jsonb_array_elements(COALESCE(p_measurements, '[]'::jsonb))
  LOOP
    v_pos := m->>'position';
    v_bar := NULLIF(btrim(m->>'bar'), '')::numeric;
    v_mm  := NULLIF(btrim(m->>'mm'),  '')::numeric;

    IF v_bar IS NULL AND v_mm IS NULL THEN
      CONTINUE;
    END IF;

    IF v_bar IS NOT NULL AND (v_bar < 0 OR v_bar > 15) THEN
      RAISE EXCEPTION 'Irreális guminyomás (% bar) a(z) % pozíción!', v_bar, v_pos;
    END IF;
    IF v_mm IS NOT NULL AND (v_mm < 0 OR v_mm > 30) THEN
      RAISE EXCEPTION 'Irreális profilmélység (% mm) a(z) % pozíción!', v_mm, v_pos;
    END IF;

    SELECT id INTO v_tire_id
    FROM tires
    WHERE vehicle_id = p_vehicle_id AND position = v_pos AND status = 'mounted';
    IF v_tire_id IS NULL THEN
      CONTINUE;
    END IF;

    -- Az aktuális érték csak akkor változik, ha ez a legfrissebb mérés
    UPDATE tires
    SET current_bar          = COALESCE(v_bar, current_bar),
        current_mm           = COALESCE(v_mm, current_mm),
        last_inspection_date = v_at
    WHERE id = v_tire_id
      AND (last_inspection_date IS NULL OR last_inspection_date <= v_at);

    INSERT INTO inspections (
      tire_id, vehicle_id, user_id,
      measured_pressure_bar, measured_tread_depth_mm,
      odometer_at_inspection, has_damage, measured_at, inspection_session_id
    ) VALUES (
      v_tire_id, p_vehicle_id, v_uid,
      v_bar, v_mm, p_odometer, false, v_at, v_session
    );

    v_saved := v_saved + 1;
  END LOOP;

  v_result := jsonb_build_object('saved', v_saved, 'odometer', p_odometer, 'session_id', v_session);

  IF p_client_id IS NOT NULL THEN
    UPDATE inspection_submissions SET result = v_result
    WHERE client_id = p_client_id AND user_id = v_uid;
  END IF;

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.save_inspection(integer, integer, jsonb, uuid, timestamptz) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.save_inspection(integer, integer, jsonb, uuid, timestamptz) TO authenticated, service_role;
