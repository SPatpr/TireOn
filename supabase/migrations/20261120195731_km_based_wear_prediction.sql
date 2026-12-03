-- =============================================================
-- KM ALAPÚ KOPÁS-ELŐREJELZÉS (2026-11-20)
--
-- Döntés: km-órás járműnél (kamion, személyautó) a várható csere
-- sürgőssége, sorrendje és fő száma KM-ben jön; a dátum csak másodlagos
-- becslés a jármű átlagos napi km-éből. Ha nincs legalább 3 mérés
-- növekvő km-állással, nincs becslés („Nincs elég adat”) – NEM esünk
-- vissza nap alapra. Pótkocsi (nincs km-óra): marad idő alapú, jelölve.
--
-- 1) company_settings: cégenként állítható km-határok
--      replacement_urgent_km  (alap  5 000) – „Sürgős”, ha ennyin belül
--      replacement_soon_km    (alap 20 000) – „Hamarosan”, ha ennyin belül
--    Írás: a meglévő company_settings_owner_write policy (csak owner).
-- 2) get_vehicle_stats: a settings-ben visszaadja a két határt
-- 3) get_fleet_analytics: upcoming_replacements km alapon (+ method,
--    km_left, at_km, mm_per_1000km); pótkocsinál idő alapon
--
-- A kliens párja: lib/vehicleStats.js (predictReplacement, urgencyOfKm).
-- =============================================================


-- ═════════════════════════════════════════════════════════════
-- 1. company_settings – km-határok
-- ═════════════════════════════════════════════════════════════

ALTER TABLE public.company_settings
  ADD COLUMN IF NOT EXISTS replacement_urgent_km integer NOT NULL DEFAULT 5000,
  ADD COLUMN IF NOT EXISTS replacement_soon_km   integer NOT NULL DEFAULT 20000;

ALTER TABLE public.company_settings DROP CONSTRAINT IF EXISTS company_settings_replacement_km_chk;
ALTER TABLE public.company_settings ADD CONSTRAINT company_settings_replacement_km_chk
  CHECK (replacement_urgent_km BETWEEN 100 AND 500000
         AND replacement_soon_km > replacement_urgent_km
         AND replacement_soon_km <= 1000000);


-- ═════════════════════════════════════════════════════════════
-- 2. get_vehicle_stats – a settings kiegészül a km-határokkal
--    (minden más változatlan, lásd 20261117120000_vehicle_stats.sql)
-- ═════════════════════════════════════════════════════════════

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
           'inspection_interval_days', COALESCE(s.inspection_interval_days, 30),
           'replacement_urgent_km',    COALESCE(s.replacement_urgent_km, 5000),
           'replacement_soon_km',      COALESCE(s.replacement_soon_km, 20000))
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
-- 3. get_fleet_analytics – km alapú várható cserék
-- ═════════════════════════════════════════════════════════════
-- Az élő definíció (2026-11-20, SECURITY INVOKER), csak az
-- upcoming_replacements rész változik:
--   • km-órás jármű (truck, car): a JELENLEG felszerelt abroncs ezen a
--     járművön mért pontjai, km > 0, legalább 3, időrendben nem csökkenő
--     km, és a km szóródik → regr_slope(mm, km). A kritikus határ km-e
--     az utolsó mérés km-éből; km_left = határ − max(jármű km, utolsó km).
--     Sürgősség a cég km-határai szerint; a dátum a jármű napi átlag-km-
--     éből (ha nincs, NULL).
--   • pótkocsi: idő alapú, mint eddig (≤ 30 nap / ≤ 120 nap).
-- urgency: critical | warning | good (a meglévő kliens szerint),
-- urgency_level: now | urgent | soon | planned.

CREATE OR REPLACE FUNCTION public.get_fleet_analytics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $function$
DECLARE
  v_company    integer := public.current_company_id();
  v_total      integer := 0;
  v_good       integer := 0;
  v_warning    integer := 0;
  v_critical   integer := 0;
  v_damaged    integer := 0;
  v_health     integer;
  v_upcoming   jsonb;
  v_damage     jsonb;
  v_alerts     jsonb;
  v_urgent_km  integer;
  v_soon_km    integer;
BEGIN
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Nincs cég rendelve a fiókhoz!';
  END IF;

  SELECT COALESCE(s.replacement_urgent_km, 5000), COALESCE(s.replacement_soon_km, 20000)
    INTO v_urgent_km, v_soon_km
  FROM (SELECT 1) one LEFT JOIN company_settings s ON s.company_id = v_company;

  WITH mounted AS (
    SELECT t.*, v.type::text AS vtype, v.plate_number,
      CASE WHEN v.type = 'truck' THEN 4 WHEN v.type = 'car' THEN 1.6 ELSE 3 END AS crit_mm,
      CASE WHEN v.type = 'truck' THEN 12 WHEN v.type = 'car' THEN 6 ELSE 10 END AS good_mm,
      CASE WHEN v.type = 'car' THEN 1.8 ELSE 6.0 END AS crit_bar,
      CASE WHEN v.type = 'car' THEN 2.6 ELSE 8.5 END AS good_bar
    FROM tires t JOIN vehicles v ON v.id = t.vehicle_id
    WHERE t.company_id = v_company AND t.status = 'mounted' AND t.vehicle_id IS NOT NULL
  ),
  classified AS (
    SELECT *,
      CASE
        WHEN (current_mm IS NOT NULL AND current_mm <= crit_mm)
          OR (current_bar IS NOT NULL AND current_bar <= crit_bar) THEN 'critical'
        WHEN (current_mm IS NOT NULL AND current_mm < good_mm)
          OR (current_bar IS NOT NULL AND current_bar < good_bar) THEN 'warning'
        ELSE 'good'
      END AS wear_status
    FROM mounted
  )
  SELECT
    count(*),
    count(*) FILTER (WHERE wear_status = 'good'),
    count(*) FILTER (WHERE wear_status = 'warning'),
    count(*) FILTER (WHERE wear_status = 'critical'),
    count(*) FILTER (WHERE has_damage IS TRUE)
  INTO v_total, v_good, v_warning, v_critical, v_damaged
  FROM classified;

  IF v_total = 0 THEN
    v_health := 100;
  ELSE
    v_health := GREATEST(0, LEAST(100,
      round(((v_good::numeric + v_warning * 0.5) / v_total) * 100) - v_damaged * 2
    ));
  END IF;

  WITH cur AS (
    -- jelenleg felszerelt abroncsok a járművel és a küszöbbel
    SELECT t.id, t.position, t.current_mm, v.id AS vehicle_id, v.plate_number,
           v.type::text AS vtype, COALESCE(v.current_km, 0) AS vehicle_km,
           (v.type IN ('truck', 'car')) AS has_km,
           CASE WHEN v.type = 'truck' THEN 4 WHEN v.type = 'car' THEN 1.6 ELSE 3 END AS crit_mm
    FROM tires t JOIN vehicles v ON v.id = t.vehicle_id
    WHERE t.company_id = v_company AND t.status = 'mounted'
  ),
  pts AS (
    -- az abroncs mérései a JELENLEGI járművén
    SELECT c.id AS tire_id, i.id AS insp_id, i.measured_at, i.measured_tread_depth_mm AS mm,
           i.odometer_at_inspection AS km,
           row_number() OVER (PARTITION BY c.id ORDER BY i.measured_at DESC, i.id DESC) AS rn_desc
    FROM cur c
    JOIN inspections i ON i.tire_id = c.id AND i.vehicle_id = c.vehicle_id
    WHERE i.measured_tread_depth_mm IS NOT NULL
  ),
  km_pts AS (
    -- csak a km-es mérések; a monotonitás köztük értendő (mint a kliensen)
    SELECT p.tire_id, p.mm, p.km,
           lag(p.km) OVER (PARTITION BY p.tire_id ORDER BY p.measured_at, p.insp_id) AS prev_km
    FROM pts p
    WHERE p.km > 0
  ),
  km_rates AS (
    SELECT k.tire_id, regr_slope(k.mm, k.km) AS slope_per_km
    FROM km_pts k
    GROUP BY k.tire_id
    HAVING count(*) >= 3
       AND bool_and(k.prev_km IS NULL OR k.km >= k.prev_km)
       AND max(k.km) > min(k.km)
  ),
  km_last AS (
    -- az utolsó km-es mérés: innen számoljuk a kritikus határ km-állását
    SELECT DISTINCT ON (p.tire_id) p.tire_id, p.mm AS km_mm, p.km AS km_km
    FROM pts p WHERE p.km > 0
    ORDER BY p.tire_id, p.measured_at DESC, p.insp_id DESC
  ),
  day_rates AS (
    SELECT p.tire_id, regr_slope(p.mm, EXTRACT(EPOCH FROM p.measured_at) / 86400.0) AS slope_per_day
    FROM pts p
    GROUP BY p.tire_id
    HAVING count(*) >= 3
  ),
  last_pt AS (
    SELECT p.tire_id, p.mm AS last_mm, p.km AS last_km, p.measured_at AS last_at
    FROM pts p WHERE p.rn_desc = 1
  ),
  daily_km AS (
    -- a jármű napi átlag-km-e a km-es mérésekből (csak a dátum-becsléshez)
    SELECT i.vehicle_id,
           (max(i.odometer_at_inspection) - min(i.odometer_at_inspection))::numeric
             / NULLIF(EXTRACT(EPOCH FROM (max(i.measured_at) - min(i.measured_at))) / 86400.0, 0) AS km_per_day
    FROM inspections i
    JOIN vehicles v ON v.id = i.vehicle_id
    WHERE v.company_id = v_company AND i.odometer_at_inspection > 0
    GROUP BY i.vehicle_id
  ),
  pred AS (
    SELECT c.id, c.position, c.plate_number, c.vtype, c.has_km,
           COALESCE(lp.last_mm, c.current_mm) AS tread_mm,
           kr.slope_per_km, dr.slope_per_day,
           -- km ág: a kritikus határ km-állása és a hátralévő km
           CASE WHEN c.has_km AND kr.slope_per_km < 0 THEN
             kl.km_km + (kl.km_mm - c.crit_mm) / abs(kr.slope_per_km)
           END AS crit_at_km,
           GREATEST(c.vehicle_km, COALESCE(kl.km_km, 0)) AS now_km,
           dk.km_per_day,
           -- idő ág (pótkocsi)
           CASE WHEN NOT c.has_km AND dr.slope_per_day < -0.0001 THEN
             (lp.last_mm - c.crit_mm) / abs(dr.slope_per_day)
               - EXTRACT(EPOCH FROM (now() AT TIME ZONE 'UTC' - lp.last_at)) / 86400.0
           END AS days_raw
    FROM cur c
    JOIN last_pt lp ON lp.tire_id = c.id
    LEFT JOIN km_rates kr ON kr.tire_id = c.id
    LEFT JOIN km_last kl ON kl.tire_id = c.id
    LEFT JOIN day_rates dr ON dr.tire_id = c.id
    LEFT JOIN daily_km dk ON dk.vehicle_id = c.vehicle_id
  ),
  scored AS (
    SELECT p.*,
      CASE WHEN p.has_km THEN 'km' ELSE 'time' END AS method,
      -- pontos érték a sürgősséghez és a sorrendhez (mint a kliensen);
      -- a 100-ra kerekítés csak a megjelenített km_left-é
      CASE WHEN p.crit_at_km IS NOT NULL THEN p.crit_at_km - p.now_km END AS km_left_raw,
      CASE WHEN p.crit_at_km IS NOT NULL THEN round(p.crit_at_km / 100.0) * 100 END AS at_km
    FROM pred p
    WHERE (p.has_km AND p.crit_at_km IS NOT NULL) OR (NOT p.has_km AND p.days_raw IS NOT NULL)
  ),
  ranked AS (
    SELECT s.*,
      CASE
        WHEN s.method = 'km' THEN
          CASE WHEN s.km_left_raw <= 0 THEN 'now'
               WHEN s.km_left_raw <= v_urgent_km THEN 'urgent'
               WHEN s.km_left_raw <= v_soon_km THEN 'soon' ELSE 'planned' END
        ELSE
          CASE WHEN s.days_raw <= 0 THEN 'now'
               WHEN s.days_raw <= 30 THEN 'urgent'
               WHEN s.days_raw <= 120 THEN 'soon' ELSE 'planned' END
      END AS urgency_level,
      -- dátum: km ágon a napi átlag-km-ből, idő ágon a napokból
      CASE
        WHEN s.method = 'km' AND s.km_per_day > 0 THEN
          (CURRENT_DATE + (GREATEST(0, s.km_left_raw / s.km_per_day))::int)
        WHEN s.method = 'time' THEN
          (CURRENT_DATE + (GREATEST(0, s.days_raw))::int)
      END AS due_date
    FROM scored s
  )
  SELECT jsonb_agg(row_to_json(x)) INTO v_upcoming FROM (
    SELECT id, position, plate_number AS plate, vtype AS vehicle_type,
      tread_mm, method,
      CASE WHEN method = 'km' THEN GREATEST(0, round(km_left_raw / 100.0) * 100)::int END AS km_left,
      CASE WHEN method = 'km' AND urgency_level <> 'now' THEN at_km::int END AS at_km,
      CASE WHEN method = 'time' THEN GREATEST(0, floor(days_raw))::int END AS days_left,
      due_date,
      CASE WHEN method = 'km' THEN round((abs(slope_per_km) * 1000)::numeric, 4) END AS mm_per_1000km,
      CASE WHEN method = 'time' THEN round(abs(slope_per_day)::numeric, 4) END AS mm_per_day,
      urgency_level,
      CASE urgency_level WHEN 'now' THEN 'critical' WHEN 'urgent' THEN 'critical'
                         WHEN 'soon' THEN 'warning' ELSE 'good' END AS urgency
    FROM ranked
    ORDER BY CASE urgency_level WHEN 'now' THEN 0 WHEN 'urgent' THEN 1 WHEN 'soon' THEN 2 ELSE 3 END,
             km_left_raw ASC NULLS LAST, days_raw ASC NULLS LAST
    LIMIT 10
  ) x;

  SELECT jsonb_agg(row_to_json(y)) INTO v_damage FROM (
    SELECT th.new_position AS position, count(*)::int AS count
    FROM tire_history th
    JOIN vehicles v ON v.id = th.vehicle_id
    WHERE v.company_id = v_company AND th.action IN ('damage_reported','photo_added')
      AND th.new_position IS NOT NULL
    GROUP BY th.new_position ORDER BY count(*) DESC LIMIT 8
  ) y;

  SELECT jsonb_agg(row_to_json(z)) INTO v_alerts FROM (
    SELECT t.position, v.plate_number AS plate, v.id AS vehicle_id,
      CASE WHEN t.has_damage THEN 'Sérült abroncs'
           WHEN t.current_bar <= (CASE WHEN v.type = 'car' THEN 1.8 ELSE 6.0 END) THEN 'Alacsony nyomás'
           ELSE 'Kritikus profilmélység' END AS title
    FROM tires t JOIN vehicles v ON v.id = t.vehicle_id
    WHERE t.company_id = v_company AND t.status = 'mounted'
      AND (t.has_damage IS TRUE
           OR (t.current_mm IS NOT NULL AND t.current_mm <= (CASE WHEN v.type = 'truck' THEN 4 WHEN v.type = 'car' THEN 1.6 ELSE 3 END))
           OR (t.current_bar IS NOT NULL AND t.current_bar <= (CASE WHEN v.type = 'car' THEN 1.8 ELSE 6.0 END)))
    LIMIT 10
  ) z;

  RETURN jsonb_build_object(
    'fleet_health_score', v_health,
    'total_tires', v_total,
    'status_breakdown', jsonb_build_object(
      'good', v_good, 'warning', v_warning, 'critical', v_critical, 'damaged', v_damaged
    ),
    'upcoming_replacements', COALESCE(v_upcoming, '[]'::jsonb),
    'frequent_damage_spots', COALESCE(v_damage, '[]'::jsonb),
    'urgent_alerts', COALESCE(v_alerts, '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_fleet_analytics() FROM anon, public;
GRANT EXECUTE ON FUNCTION public.get_fleet_analytics() TO authenticated;
