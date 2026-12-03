-- =============================================================
-- JÁRMŰ STATISZTIKA – backend (2026-11-17)
--
-- 1) company_settings: két láthatósági flag + ellenőrzési gyakoriság
--      stats_visible_to_managers / stats_visible_to_drivers (alap: false)
--      inspection_interval_days (alap: 30) – "lejárt" ellenőrzés és a
--      kimaradt ellenőrzések (A3) számításához
--    Írás: a meglévő company_settings_owner_write policy (csak owner).
-- 2) inspections.inspection_session_id – egy ellenőrzés (egy mentés)
--    sorai közös azonosítót kapnak (A2):
--      • save_inspection: hívásonként egy gen_random_uuid()
--      • BEFORE INSERT trigger: a közvetlen insertek (tireAPI egyedi
--        kerékmérés) az ugyanazon jármű 10 percen belüli előző
--        mérésének sessionjébe kerülnek, különben új session
--      • a régi sorok visszatöltése ugyanezzel a 10 perces szabállyal
-- 3) can_view_vehicle_stats(p_vehicle_id) – a kliens canViewVehicleStats
--    szerveroldali párja (owner/admin mindig; manager flag + hatókör;
--    sofőr flag + saját jármű)
-- 4) get_vehicle_stats(p_vehicle_id, p_since) – NYERS adat (B5), a
--    számítás a kliensen fut (lib/vehicleStats.js)
-- 5) get_vehicle_events(...) – lapozott idővonal + darabszámok
-- 6) get_fleet_analytics: a kopás-predikció minimuma 2 → 3 mérés (B1)
--
-- Időbélyegek: a measured_at / event_date "timestamp without time zone"
-- UTC-ben (Supabase alap); a JSON-ba timestamptz-ként (UTC eltolással)
-- kerülnek, hogy a kliens pontosan értelmezze.
-- =============================================================


-- ═════════════════════════════════════════════════════════════
-- 1. company_settings
-- ═════════════════════════════════════════════════════════════

ALTER TABLE public.company_settings
  ADD COLUMN IF NOT EXISTS stats_visible_to_managers boolean  NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS stats_visible_to_drivers  boolean  NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS inspection_interval_days  smallint NOT NULL DEFAULT 30;

ALTER TABLE public.company_settings DROP CONSTRAINT IF EXISTS company_settings_inspection_interval_chk;
ALTER TABLE public.company_settings ADD CONSTRAINT company_settings_inspection_interval_chk
  CHECK (inspection_interval_days BETWEEN 1 AND 365);


-- ═════════════════════════════════════════════════════════════
-- 2. inspections.inspection_session_id
-- ═════════════════════════════════════════════════════════════

ALTER TABLE public.inspections ADD COLUMN IF NOT EXISTS inspection_session_id uuid;

CREATE INDEX IF NOT EXISTS inspections_vehicle_measured_idx
  ON public.inspections (vehicle_id, measured_at);
CREATE INDEX IF NOT EXISTS inspections_session_idx
  ON public.inspections (inspection_session_id);
CREATE INDEX IF NOT EXISTS tire_history_tire_event_idx
  ON public.tire_history (tire_id, event_date);
CREATE INDEX IF NOT EXISTS tire_history_vehicle_event_idx
  ON public.tire_history (vehicle_id, event_date);

-- Visszatöltés: járművenként időrendben új session kezdődik, ha az előző
-- méréstől több mint 10 perc telt el. (A CTE a volatile gen_random_uuid()
-- miatt materializálódik → csoportonként EGY azonosító.)
WITH ordered AS (
  SELECT id, vehicle_id, measured_at,
    CASE WHEN lag(measured_at) OVER w IS NULL
              OR measured_at - lag(measured_at) OVER w > interval '10 minutes'
         THEN 1 ELSE 0 END AS brk
  FROM public.inspections
  WHERE inspection_session_id IS NULL
  WINDOW w AS (PARTITION BY vehicle_id ORDER BY measured_at, id)
),
grouped AS (
  SELECT id, vehicle_id,
    sum(brk) OVER (PARTITION BY vehicle_id ORDER BY measured_at, id) AS g
  FROM ordered
),
ids AS (
  SELECT d.vehicle_id, d.g, gen_random_uuid() AS sid
  FROM (SELECT DISTINCT vehicle_id, g FROM grouped) d
)
UPDATE public.inspections i
SET inspection_session_id = ids.sid
FROM grouped
JOIN ids ON ids.vehicle_id IS NOT DISTINCT FROM grouped.vehicle_id AND ids.g = grouped.g
WHERE i.id = grouped.id;

-- Fallback trigger a közvetlen insertekhez
CREATE OR REPLACE FUNCTION public.assign_inspection_session()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  IF NEW.inspection_session_id IS NULL THEN
    SELECT i.inspection_session_id INTO NEW.inspection_session_id
    FROM inspections i
    WHERE i.vehicle_id = NEW.vehicle_id
      AND i.inspection_session_id IS NOT NULL
      AND i.measured_at BETWEEN COALESCE(NEW.measured_at, now()) - interval '10 minutes'
                            AND COALESCE(NEW.measured_at, now())
    ORDER BY i.measured_at DESC, i.id DESC
    LIMIT 1;

    IF NEW.inspection_session_id IS NULL THEN
      NEW.inspection_session_id := gen_random_uuid();
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.assign_inspection_session() FROM anon, authenticated, public;

DROP TRIGGER IF EXISTS trg_assign_inspection_session ON public.inspections;
CREATE TRIGGER trg_assign_inspection_session
  BEFORE INSERT ON public.inspections
  FOR EACH ROW EXECUTE FUNCTION public.assign_inspection_session();

-- save_inspection: az éles definíció (= 20260715074300_save_inspection_rpc.sql)
-- + hívásonként egy session-azonosító, amit vissza is ad.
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
  v_session  uuid := gen_random_uuid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Nem vagy bejelentkezve!';
  END IF;

  SELECT company_id, role INTO v_company, v_role FROM profiles WHERE id = v_uid;
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Nincs cég rendelve a fiókhoz!';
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

    UPDATE tires
    SET current_bar          = COALESCE(v_bar, current_bar),
        current_mm           = COALESCE(v_mm, current_mm),
        last_inspection_date = now()
    WHERE id = v_tire_id;

    INSERT INTO inspections (
      tire_id, vehicle_id, user_id,
      measured_pressure_bar, measured_tread_depth_mm,
      odometer_at_inspection, has_damage, measured_at, inspection_session_id
    ) VALUES (
      v_tire_id, p_vehicle_id, v_uid,
      v_bar, v_mm, p_odometer, false, now(), v_session
    );

    v_saved := v_saved + 1;
  END LOOP;

  RETURN jsonb_build_object('saved', v_saved, 'odometer', p_odometer, 'session_id', v_session);
END;
$$;

REVOKE ALL ON FUNCTION public.save_inspection(integer, integer, jsonb) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.save_inspection(integer, integer, jsonb) TO authenticated;


-- ═════════════════════════════════════════════════════════════
-- 3. Jogosultság
-- ═════════════════════════════════════════════════════════════
-- Kliens párja: lib/permissions.js → canViewVehicleStats.
-- Hozzárendelés nélküli manager mindent lát (A6, mint can_manage_vehicle).

CREATE OR REPLACE FUNCTION public.can_view_vehicle_stats(p_vehicle_id integer)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
  SELECT EXISTS (
    SELECT 1
    FROM vehicles v
    LEFT JOIN company_settings s ON s.company_id = v.company_id
    WHERE v.id = p_vehicle_id
      AND v.company_id = public.current_company_id()
      AND (
        public.my_rank() >= 3
        OR (public.my_rank() = 2
            AND COALESCE(s.stats_visible_to_managers, false)
            AND (NOT public.has_vehicle_scope()
                 OR EXISTS (SELECT 1 FROM driver_vehicles dv
                            WHERE dv.profile_id = (SELECT auth.uid()) AND dv.vehicle_id = v.id)))
        OR (public.my_rank() = 1
            AND COALESCE(s.stats_visible_to_drivers, false)
            AND EXISTS (SELECT 1 FROM driver_vehicles dv
                        WHERE dv.profile_id = (SELECT auth.uid()) AND dv.vehicle_id = v.id))
      )
  );
$fn$;

REVOKE ALL ON FUNCTION public.can_view_vehicle_stats(integer) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.can_view_vehicle_stats(integer) TO authenticated;


-- ═════════════════════════════════════════════════════════════
-- Segéd: egy mérés pozíciója a mérés IDEJÉN (A1)
-- ═════════════════════════════════════════════════════════════
-- 1) az abroncs utolsó, a mérés előtti esemény új pozíciója ezen a járművön
--    (mounted / rotated / registered)
-- 2) ha nincs ilyen: az első, a mérés UTÁNI esemény régi pozíciója
--    (pl. a naplózás bevezetése előtt felszerelt abroncs első rotációja)
-- 3) végül az abroncs mostani pozíciója, ha még ezen a járművön van
-- A rotate_tires ideiglenes "__ROT_" pozícióit kihagyjuk.

CREATE OR REPLACE FUNCTION public.tire_position_at(
  p_tire_id integer, p_vehicle_id integer, p_at timestamp
)
RETURNS varchar
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
  SELECT COALESCE(
    (SELECT th.new_position FROM tire_history th
      WHERE th.tire_id = p_tire_id AND th.vehicle_id = p_vehicle_id
        AND th.action IN ('mounted','rotated','registered')
        AND th.new_position IS NOT NULL AND th.new_position NOT LIKE '\_\_ROT\_%'
        AND th.event_date <= p_at
      ORDER BY th.event_date DESC, th.id DESC LIMIT 1),
    (SELECT th.old_position FROM tire_history th
      WHERE th.tire_id = p_tire_id AND th.vehicle_id = p_vehicle_id
        AND th.old_position IS NOT NULL AND th.old_position NOT LIKE '\_\_ROT\_%'
        AND th.event_date > p_at
      ORDER BY th.event_date ASC, th.id ASC LIMIT 1),
    (SELECT t.position FROM tires t
      WHERE t.id = p_tire_id AND t.vehicle_id = p_vehicle_id)
  );
$fn$;

-- Csak a statisztika-RPC-k használják (definer-kontextusban)
REVOKE ALL ON FUNCTION public.tire_position_at(integer, integer, timestamp) FROM anon, authenticated, public;


-- ═════════════════════════════════════════════════════════════
-- 4. get_vehicle_stats – nyers adat a statisztika-képernyőhöz
-- ═════════════════════════════════════════════════════════════
-- measurements: a p_since óta mért sorok + a JELENLEG felszerelt abroncsok
--   teljes élettartamának mérései ezen a járművön (kopás-fallback, C5)
-- sessions: MINDEN ellenőrzés (utolsó ellenőrzés, kimaradások – A3)
-- damage: sérülés-események p_since óta (hotspot)

CREATE OR REPLACE FUNCTION public.get_vehicle_stats(
  p_vehicle_id integer,
  p_since      timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_since   timestamp := CASE WHEN p_since IS NULL THEN NULL ELSE p_since AT TIME ZONE 'UTC' END;
  v_vehicle jsonb;
  v_settings jsonb;
  v_tires   jsonb;
  v_meas    jsonb;
  v_sess    jsonb;
  v_damage  jsonb;
BEGIN
  IF NOT public.can_view_vehicle_stats(p_vehicle_id) THEN
    RAISE EXCEPTION 'Nincs jogosultságod a statisztika megtekintéséhez.'
      USING ERRCODE = '42501';
  END IF;

  SELECT to_jsonb(x) INTO v_vehicle FROM (
    SELECT v.id, v.plate_number, v.brand, v.model, v.type::text AS type, v.year,
           v.current_km, v.axle_count, v.axle_config, v.twin_wheels
    FROM vehicles v WHERE v.id = p_vehicle_id
  ) x;

  SELECT jsonb_build_object(
           'inspection_interval_days', COALESCE(s.inspection_interval_days, 30))
    INTO v_settings
  FROM vehicles v LEFT JOIN company_settings s ON s.company_id = v.company_id
  WHERE v.id = p_vehicle_id;

  SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.position), '[]'::jsonb) INTO v_tires FROM (
    SELECT t.id, t.position, t.brand, t.model, t.size,
           t.current_mm, t.current_bar, t.has_damage,
           t.last_inspection_date AT TIME ZONE 'UTC' AS last_inspection_date
    FROM tires t
    WHERE t.vehicle_id = p_vehicle_id AND t.status = 'mounted'
  ) x;

  SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.measured_at, x.id), '[]'::jsonb) INTO v_meas FROM (
    SELECT i.id, i.tire_id,
           public.tire_position_at(i.tire_id, i.vehicle_id, i.measured_at) AS position,
           i.measured_at AT TIME ZONE 'UTC' AS measured_at,
           i.measured_tread_depth_mm AS mm,
           i.measured_pressure_bar  AS bar,
           i.odometer_at_inspection AS km,
           i.inspection_session_id  AS session_id
    FROM inspections i
    WHERE i.vehicle_id = p_vehicle_id
      AND (v_since IS NULL
           OR i.measured_at >= v_since
           OR i.tire_id IN (SELECT t.id FROM tires t
                            WHERE t.vehicle_id = p_vehicle_id AND t.status = 'mounted'))
  ) x;

  SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.date), '[]'::jsonb) INTO v_sess FROM (
    SELECT i.inspection_session_id AS id,
           min(i.measured_at) AT TIME ZONE 'UTC' AS date,
           max(i.odometer_at_inspection) AS km,
           count(*)::int AS positions,
           (array_agg(p.full_name ORDER BY i.id))[1] AS user_name
    FROM inspections i
    LEFT JOIN profiles p ON p.id = i.user_id
    WHERE i.vehicle_id = p_vehicle_id AND i.inspection_session_id IS NOT NULL
    GROUP BY i.inspection_session_id
  ) x;

  SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.date), '[]'::jsonb) INTO v_damage FROM (
    SELECT th.id, th.new_position AS position, th.event_date AT TIME ZONE 'UTC' AS date
    FROM tire_history th
    WHERE th.vehicle_id = p_vehicle_id AND th.action = 'damage_reported'
      AND th.new_position IS NOT NULL
      AND (v_since IS NULL OR th.event_date >= v_since)
  ) x;

  RETURN jsonb_build_object(
    'vehicle',      v_vehicle,
    'settings',     v_settings,
    'tires',        v_tires,
    'measurements', v_meas,
    'sessions',     v_sess,
    'damage',       v_damage
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_vehicle_stats(integer, timestamptz) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.get_vehicle_stats(integer, timestamptz) TO authenticated;


-- ═════════════════════════════════════════════════════════════
-- 5. get_vehicle_events – lapozott idővonal
-- ═════════════════════════════════════════════════════════════
-- p_type: 'all' | 'inspection' | 'mount' (fel- ÉS leszerelés) | 'rotation' | 'damage'
-- Elem: { id, type, date, position, from, to, user_name, km, positions,
--         brand, model, size, mm, notes }
--   type: inspection | mount | unmount | rotation | damage
-- A rotációs csere két naplósort ír (A→B és B→A); a párból csak egyet adunk.

CREATE OR REPLACE FUNCTION public.get_vehicle_events(
  p_vehicle_id integer,
  p_since      timestamptz DEFAULT NULL,
  p_type       text        DEFAULT 'all',
  p_limit      integer     DEFAULT 10,
  p_offset     integer     DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_since  timestamp := CASE WHEN p_since IS NULL THEN NULL ELSE p_since AT TIME ZONE 'UTC' END;
  v_result jsonb;
BEGIN
  IF NOT public.can_view_vehicle_stats(p_vehicle_id) THEN
    RAISE EXCEPTION 'Nincs jogosultságod a statisztika megtekintéséhez.'
      USING ERRCODE = '42501';
  END IF;

  WITH ev AS (
    -- Ellenőrzések (sessionönként egy)
    SELECT 'i:' || i.inspection_session_id AS id, 'inspection'::text AS type, 'inspection'::text AS filter_key,
           min(i.measured_at) AS date, NULL::varchar AS position,
           NULL::varchar AS from_pos, NULL::varchar AS to_pos,
           (array_agg(p.full_name ORDER BY i.id))[1]::varchar AS user_name,
           max(i.odometer_at_inspection) AS km, count(*)::int AS positions,
           NULL::varchar AS brand, NULL::varchar AS model, NULL::varchar AS size,
           NULL::numeric AS mm, NULL::text AS notes
    FROM inspections i
    LEFT JOIN profiles p ON p.id = i.user_id
    WHERE i.vehicle_id = p_vehicle_id AND i.inspection_session_id IS NOT NULL
    GROUP BY i.inspection_session_id
    HAVING v_since IS NULL OR min(i.measured_at) >= v_since

    UNION ALL
    -- Felszerelés: az abroncs adatai + az első mérés a felszerelés után
    SELECT 'h:' || th.id, 'mount', 'mount', th.event_date, th.new_position, NULL, NULL, NULL, NULL, NULL,
           t.brand, t.model, t.size,
           (SELECT i.measured_tread_depth_mm FROM inspections i
             WHERE i.tire_id = th.tire_id AND i.measured_at >= th.event_date
               AND i.measured_tread_depth_mm IS NOT NULL
             ORDER BY i.measured_at LIMIT 1),
           th.notes
    FROM tire_history th
    LEFT JOIN tires t ON t.id = th.tire_id
    WHERE th.vehicle_id = p_vehicle_id AND th.action = 'mounted'
      AND (v_since IS NULL OR th.event_date >= v_since)

    UNION ALL
    -- Leszerelés (raktárba): az utolsó mért profil a leszerelés előtt
    SELECT 'h:' || th.id, 'unmount', 'mount', th.event_date, th.old_position, NULL, NULL, NULL, NULL, NULL,
           t.brand, t.model, t.size,
           (SELECT i.measured_tread_depth_mm FROM inspections i
             WHERE i.tire_id = th.tire_id AND i.measured_at <= th.event_date
               AND i.measured_tread_depth_mm IS NOT NULL
             ORDER BY i.measured_at DESC LIMIT 1),
           th.notes
    FROM tire_history th
    LEFT JOIN tires t ON t.id = th.tire_id
    WHERE th.vehicle_id = p_vehicle_id AND th.action = 'stock_out'
      AND (v_since IS NULL OR th.event_date >= v_since)

    UNION ALL
    -- Rotáció (a csere-pár második sorát kihagyjuk)
    SELECT 'h:' || th.id, 'rotation', 'rotation', th.event_date, NULL, th.old_position, th.new_position,
           NULL, NULL, NULL, NULL, NULL, NULL, NULL, th.notes
    FROM tire_history th
    WHERE th.vehicle_id = p_vehicle_id AND th.action = 'rotated'
      AND (v_since IS NULL OR th.event_date >= v_since)
      AND NOT EXISTS (
        SELECT 1 FROM tire_history o
        WHERE o.vehicle_id = th.vehicle_id AND o.action = 'rotated'
          AND o.id < th.id
          AND o.old_position = th.new_position AND o.new_position = th.old_position
          AND abs(EXTRACT(EPOCH FROM (o.event_date - th.event_date))) <= 10
      )

    UNION ALL
    -- Sérülés
    SELECT 'h:' || th.id, 'damage', 'damage', th.event_date, th.new_position, NULL, NULL,
           NULL, NULL, NULL, NULL, NULL, NULL, NULL, th.notes
    FROM tire_history th
    WHERE th.vehicle_id = p_vehicle_id AND th.action = 'damage_reported'
      AND (v_since IS NULL OR th.event_date >= v_since)
  ),
  counts AS (
    SELECT jsonb_build_object(
             'all',        count(*),
             'inspection', count(*) FILTER (WHERE filter_key = 'inspection'),
             'mount',      count(*) FILTER (WHERE filter_key = 'mount'),
             'rotation',   count(*) FILTER (WHERE filter_key = 'rotation'),
             'damage',     count(*) FILTER (WHERE filter_key = 'damage')) AS c
    FROM ev
  ),
  page AS (
    SELECT e.* FROM ev e
    WHERE COALESCE(p_type, 'all') = 'all' OR e.filter_key = p_type
    ORDER BY e.date DESC, e.id DESC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 10), 200))
    OFFSET GREATEST(0, COALESCE(p_offset, 0))
  )
  SELECT jsonb_build_object(
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', x.id, 'type', x.type, 'date', x.date AT TIME ZONE 'UTC',
               'position', x.position, 'from', x.from_pos, 'to', x.to_pos,
               'user_name', x.user_name, 'km', x.km, 'positions', x.positions,
               'brand', x.brand, 'model', x.model, 'size', x.size,
               'mm', x.mm, 'notes', x.notes)
             ORDER BY x.date DESC, x.id DESC)
      FROM page x), '[]'::jsonb),
    'counts', (SELECT c FROM counts),
    'total',  CASE WHEN COALESCE(p_type, 'all') = 'all' THEN ((SELECT c FROM counts)->>'all')::int
                   ELSE COALESCE(((SELECT c FROM counts)->>p_type)::int, 0) END
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_vehicle_events(integer, timestamptz, text, integer, integer) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.get_vehicle_events(integer, timestamptz, text, integer, integer) TO authenticated;


-- ═════════════════════════════════════════════════════════════
-- 6. get_fleet_analytics: kopás-predikció minimum 3 mérés (B1)
-- ═════════════════════════════════════════════════════════════
-- Az ÉLŐ definíción cseréljük a küszöböt (nem írjuk felül a törzset egy
-- esetleg régebbi fájlverzióval). Ha a minta nincs meg, hibával leáll.

DO $do$
DECLARE
  v_def text := pg_get_functiondef('public.get_fleet_analytics()'::regprocedure);
BEGIN
  IF position('HAVING count(*) >= 3' IN v_def) > 0 THEN
    RETURN; -- már alkalmazva
  END IF;
  IF position('HAVING count(*) >= 2' IN v_def) = 0 THEN
    RAISE EXCEPTION 'get_fleet_analytics: a "HAVING count(*) >= 2" minta nem található';
  END IF;
  EXECUTE replace(v_def, 'HAVING count(*) >= 2', 'HAVING count(*) >= 3');
END;
$do$;
