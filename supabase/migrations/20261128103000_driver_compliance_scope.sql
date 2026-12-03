-- =============================================================
-- ADATFELTÖLTÉSI FEGYELEM – get_driver_compliance() javítása
-- (FIX-23, FIX-51, FIX-63 + két kapcsolódó hiba) – user döntése 2026-11-28
--
-- FIX-63: a listán, az átlagban, az „Aktív sofőr” számban és az idősorban
--   CSAK aktív sofőrök (role = 'driver') szerepelnek.
-- FIX-23 (1A): a manager, akinek van jármű-hozzárendelése, csak a SAJÁT
--   járműveihez rendelt sofőröket látja (mint can_see_vehicle). Hozzárendelés
--   nélkül a cég összes sofőrét. A számokban a sofőr ÖSSZES céges mérése
--   szerepel (az ő fegyelmét mutatja) – ehhez a függvény SECURITY DEFINER
--   lett, mert a manager RLS-e a hatókörén kívüli mérést nem látná; a cég és
--   a szerepkör ellenőrzése ezért a függvényen belül történik.
-- FIX-51 (2): a „Tegnap / X napja” naptári napot számol, és a napi/heti/havi
--   bontás is budapesti idő szerint vág. (Az inspections.measured_at
--   időzóna nélküli UTC – az app is így olvassa.)
-- Bejelentés-szám (3A): egy bejelentés EGY, akárhány kereket mértek
--   (inspection_session_id; régi soroknál jármű + mérési időpont).
--
-- A válasz szerkezete változatlan; a period_from / period_to / last_upload
-- továbbra is időzóna nélküli UTC, a timeline.bucket budapesti naptári nap.
-- =============================================================

CREATE OR REPLACE FUNCTION public.get_driver_compliance(p_cadence text DEFAULT 'daily'::text, p_periods integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tz        constant text := 'Europe/Budapest';
  v_uid       uuid := auth.uid();
  v_company   integer;
  v_role      user_role;
  v_status    text;
  v_scoped    boolean;
  v_ids       uuid[];                                 -- a hatókörbe tartozó sofőrök
  v_trunc     text;
  v_step      interval;
  v_periods   integer;
  v_now       timestamp := now() AT TIME ZONE v_tz;   -- budapesti helyi idő
  v_start     timestamp;                              -- helyi idő
  v_staff     jsonb;
  v_timeline  jsonb;
  v_total     integer := 0;
  v_active    integer := 0;
  v_insp      integer := 0;
  v_avg       integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Nem vagy bejelentkezve!';
  END IF;

  SELECT company_id, role, status::text INTO v_company, v_role, v_status FROM profiles WHERE id = v_uid;
  IF v_company IS NULL OR v_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Nincs cég rendelve a fiókhoz!';
  END IF;
  IF v_role NOT IN ('owner','admin','manager') THEN
    RAISE EXCEPTION 'Ez a kimutatás csak a cégvezetés számára érhető el!';
  END IF;

  -- Manager jármű-hozzárendeléssel → csak a saját járműveihez rendelt sofőrök
  v_scoped := v_role = 'manager'
              AND EXISTS (SELECT 1 FROM driver_vehicles WHERE profile_id = v_uid);

  v_trunc := CASE lower(COALESCE(p_cadence, 'daily'))
               WHEN 'daily'   THEN 'day'
               WHEN 'weekly'  THEN 'week'
               WHEN 'monthly' THEN 'month'
             END;
  IF v_trunc IS NULL THEN
    RAISE EXCEPTION 'Ismeretlen ütem: % (daily | weekly | monthly)', p_cadence;
  END IF;

  v_step := CASE v_trunc
              WHEN 'day'  THEN interval '1 day'
              WHEN 'week' THEN interval '1 week'
              ELSE             interval '1 month'
            END;

  v_periods := GREATEST(1, LEAST(60, COALESCE(p_periods,
                 CASE v_trunc WHEN 'day' THEN 30 WHEN 'week' THEN 12 ELSE 6 END)));

  v_start := date_trunc(v_trunc, v_now) - (v_periods - 1) * v_step;

  -- A hatókörbe tartozó aktív sofőrök
  v_ids := ARRAY(
  SELECT p.id
  FROM profiles p
  WHERE p.company_id = v_company
    AND p.status = 'active'
    AND p.role = 'driver'
    AND (NOT v_scoped OR EXISTS (
          SELECT 1 FROM driver_vehicles dv
          JOIN driver_vehicles mv ON mv.vehicle_id = dv.vehicle_id AND mv.profile_id = v_uid
          WHERE dv.profile_id = p.id)));

  WITH staff_insp AS (
    -- A sofőrök céges mérései: helyi idő + bejelentés-azonosító
    SELECT i.user_id,
           i.measured_at                                        AS utc_at,
           (i.measured_at AT TIME ZONE 'UTC') AT TIME ZONE v_tz AS local_at,
           COALESCE(i.inspection_session_id::text,
                    i.vehicle_id::text || '|' || i.measured_at::text) AS report_key
    FROM inspections i
    JOIN vehicles v ON v.id = i.vehicle_id
    WHERE v.company_id = v_company
      AND i.user_id = ANY (v_ids)
  ),
  agg AS (
    SELECT si.user_id,
           count(DISTINCT si.report_key)::int                     AS insp_count,
           count(DISTINCT date_trunc(v_trunc, si.local_at))::int  AS active_periods
    FROM staff_insp si
    WHERE si.local_at >= v_start
    GROUP BY si.user_id
  ),
  last_up AS (
    SELECT si.user_id, max(si.utc_at) AS last_at, max(si.local_at) AS last_local
    FROM staff_insp si
    GROUP BY si.user_id
  ),
  veh AS (
    SELECT DISTINCT ON (dv.profile_id) dv.profile_id, ve.plate_number
    FROM driver_vehicles dv
    JOIN vehicles ve ON ve.id = dv.vehicle_id
    WHERE ve.company_id = v_company
    ORDER BY dv.profile_id, dv.created_at DESC
  ),
  calc AS (
    SELECT p.id, p.full_name, p.role::text AS role, p.avatar_url, p.phone_number,
           veh.plate_number AS plate,
           COALESCE(a.insp_count, 0)     AS inspection_count,
           COALESCE(a.active_periods, 0) AS active_periods,
           v_periods                     AS expected_periods,
           round(COALESCE(a.active_periods, 0)::numeric * 100 / v_periods)::int AS compliance_rate,
           l.last_at AS last_upload,
           CASE WHEN l.last_local IS NULL THEN NULL
                ELSE (v_now::date - l.last_local::date)
           END AS days_since_last
    FROM profiles p
    LEFT JOIN agg     a   ON a.user_id    = p.id
    LEFT JOIN last_up l   ON l.user_id    = p.id
    LEFT JOIN veh         ON veh.profile_id = p.id
    WHERE p.id = ANY (v_ids)
  ),
  ranked AS (
    SELECT c.*,
           CASE WHEN c.compliance_rate >= 80 THEN 'good'
                WHEN c.compliance_rate >= 50 THEN 'warning'
                ELSE 'critical'
           END AS status
    FROM calc c
  )
  SELECT
    jsonb_agg(row_to_json(r) ORDER BY r.compliance_rate ASC, r.full_name ASC),
    count(*)::int,
    (count(*) FILTER (WHERE r.inspection_count > 0))::int,
    COALESCE(sum(r.inspection_count), 0)::int,
    COALESCE(round(avg(r.compliance_rate)), 0)::int
  INTO v_staff, v_total, v_active, v_insp, v_avg
  FROM ranked r;

  SELECT jsonb_agg(row_to_json(t) ORDER BY t.bucket)
  INTO v_timeline
  FROM (
    SELECT g.b::date                   AS bucket,
           COALESCE(c.cnt, 0)::int     AS count,
           COALESCE(c.drivers, 0)::int AS drivers
    FROM generate_series(v_start, date_trunc(v_trunc, v_now), v_step) AS g(b)
    LEFT JOIN (
      SELECT date_trunc(v_trunc, x.local_at) AS bucket,
             count(DISTINCT x.report_key)    AS cnt,
             count(DISTINCT x.user_id)       AS drivers
      FROM (
        SELECT i.user_id,
               (i.measured_at AT TIME ZONE 'UTC') AT TIME ZONE v_tz AS local_at,
               COALESCE(i.inspection_session_id::text,
                        i.vehicle_id::text || '|' || i.measured_at::text) AS report_key
        FROM inspections i
        JOIN vehicles v ON v.id = i.vehicle_id
        WHERE v.company_id = v_company
          AND i.user_id = ANY (v_ids)
      ) x
      WHERE x.local_at >= v_start
      GROUP BY 1
    ) c ON c.bucket = g.b
  ) t;

  RETURN jsonb_build_object(
    'cadence', CASE v_trunc WHEN 'day' THEN 'daily' WHEN 'week' THEN 'weekly' ELSE 'monthly' END,
    'periods', v_periods,
    'period_from', (v_start AT TIME ZONE v_tz) AT TIME ZONE 'UTC',
    'period_to', now() AT TIME ZONE 'UTC',
    'totals', jsonb_build_object(
      'staff',               v_total,
      'active_staff',        v_active,
      'silent_staff',        v_total - v_active,
      'inspections',         v_insp,
      'avg_compliance_rate', v_avg
    ),
    'staff',    COALESCE(v_staff, '[]'::jsonb),
    'timeline', COALESCE(v_timeline, '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_driver_compliance(text, integer) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.get_driver_compliance(text, integer) TO authenticated;
