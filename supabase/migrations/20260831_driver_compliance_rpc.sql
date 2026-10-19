-- =============================================================
-- ADATFELTÖLTÉSI FEGYELEM (compliance) – kimutatás munkatársanként
--
-- Tématerv-pont: "alkalmazottak milyen rendszerességgel töltik fel az
-- adatokat (napi, heti, havi)". Az adat eddig is gyűlt az inspections
-- táblában (user_id + measured_at), csak nem volt aggregálva.
--
-- A get_driver_compliance() a választott ütem (napi/heti/havi) szerint
-- IDŐSZAKOKRA bontja a vizsgált ablakot, és munkatársanként megnézi,
-- hány időszakban volt EGYÁLTALÁN feltöltés:
--   compliance_rate = (aktív időszakok / elvárt időszakok) * 100
-- Így a "rendszeresség" mérhető: aki minden nap tölt fel, 100%-os;
-- aki 30 napból 6-ban, az 20%-os – függetlenül attól, hogy egy-egy
-- alkalommal hány kereket mért le.
--
-- Biztonság: SECURITY INVOKER – az RLS marad az igazi határ. Az
-- inspections SELECT policy amúgy is cégen belül enged olvasni, ezért
-- itt CSAK egy üzleti kaput teszünk rá: a kimutatás a cégvezetésé
-- (owner/admin/manager), a sofőr ne lássa a kollégái rangsorát.
-- =============================================================

CREATE OR REPLACE FUNCTION public.get_driver_compliance(
  p_cadence text    DEFAULT 'daily',   -- 'daily' | 'weekly' | 'monthly'
  p_periods integer DEFAULT NULL       -- hány időszakra visszamenőleg
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_company   integer;
  v_role      user_role;
  v_trunc     text;
  v_step      interval;
  v_periods   integer;
  v_now       timestamp := now()::timestamp;
  v_start     timestamp;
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

  SELECT company_id, role INTO v_company, v_role FROM profiles WHERE id = v_uid;
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Nincs cég rendelve a fiókhoz!';
  END IF;
  IF v_role NOT IN ('owner','admin','manager') THEN
    RAISE EXCEPTION 'Ez a kimutatás csak a cégvezetés számára érhető el!';
  END IF;

  -- Ütem → date_trunc egység + lépésköz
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

  -- Alapértelmezett ablak: 30 nap / 12 hét / 6 hónap (max 60 időszak)
  v_periods := GREATEST(1, LEAST(60, COALESCE(p_periods,
                 CASE v_trunc WHEN 'day' THEN 30 WHEN 'week' THEN 12 ELSE 6 END)));

  -- Az ablak az AKTUÁLIS (még futó) időszakkal együtt értendő
  v_start := date_trunc(v_trunc, v_now) - (v_periods - 1) * v_step;

  -- ── MUNKATÁRSANKÉNTI BONTÁS ────────────────────────────────
  WITH company_insp AS (
    -- A cég összes ellenőrzése, feltöltőhöz kötve
    SELECT i.user_id, i.measured_at
    FROM inspections i
    JOIN vehicles v ON v.id = i.vehicle_id
    WHERE v.company_id = v_company AND i.user_id IS NOT NULL
  ),
  staff AS (
    -- Minden sofőr + bárki más, aki az ablakban ténylegesen töltött fel
    -- (pl. a saját járművét lemérő menedzser is bekerül a kimutatásba)
    SELECT p.id, p.full_name, p.role, p.avatar_url, p.phone_number
    FROM profiles p
    WHERE p.company_id = v_company
      AND (
        p.role = 'driver'
        OR EXISTS (
          SELECT 1 FROM company_insp ci
          WHERE ci.user_id = p.id AND ci.measured_at >= v_start
        )
      )
  ),
  agg AS (
    SELECT ci.user_id,
           count(*)::int AS insp_count,
           count(DISTINCT date_trunc(v_trunc, ci.measured_at))::int AS active_periods
    FROM company_insp ci
    WHERE ci.measured_at >= v_start
    GROUP BY ci.user_id
  ),
  last_up AS (
    -- Utolsó feltöltés – SZÁNDÉKOSAN az ablakon kívülre is visszanéz,
    -- hogy a "néma" munkatársnál is lássuk, mikor töltött fel utoljára
    SELECT ci.user_id, max(ci.measured_at) AS last_at
    FROM company_insp ci
    GROUP BY ci.user_id
  ),
  veh AS (
    -- A munkatárs legutóbb hozzárendelt járműve (many-to-many kapcsolótábla)
    SELECT DISTINCT ON (dv.profile_id) dv.profile_id, ve.plate_number
    FROM driver_vehicles dv
    JOIN vehicles ve ON ve.id = dv.vehicle_id
    WHERE ve.company_id = v_company
    ORDER BY dv.profile_id, dv.created_at DESC
  ),
  calc AS (
    SELECT s.id, s.full_name, s.role::text AS role, s.avatar_url, s.phone_number,
           veh.plate_number AS plate,
           COALESCE(a.insp_count, 0)     AS inspection_count,
           COALESCE(a.active_periods, 0) AS active_periods,
           v_periods                     AS expected_periods,
           round(COALESCE(a.active_periods, 0)::numeric * 100 / v_periods)::int AS compliance_rate,
           l.last_at AS last_upload,
           CASE WHEN l.last_at IS NULL THEN NULL
                ELSE floor(EXTRACT(EPOCH FROM (v_now - l.last_at)) / 86400)::int
           END AS days_since_last
    FROM staff s
    LEFT JOIN agg     a   ON a.user_id    = s.id
    LEFT JOIN last_up l   ON l.user_id    = s.id
    LEFT JOIN veh         ON veh.profile_id = s.id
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

  -- ── IDŐSOR (cégszintű feltöltés-eloszlás időszakonként) ────
  -- generate_series-szel az ÜRES időszakok is 0-val jelennek meg,
  -- így a diagram nem hazudik folytonosságot.
  SELECT jsonb_agg(row_to_json(t) ORDER BY t.bucket)
  INTO v_timeline
  FROM (
    SELECT g.b::date                  AS bucket,
           COALESCE(c.cnt, 0)::int    AS count,
           COALESCE(c.drivers, 0)::int AS drivers
    FROM generate_series(v_start, date_trunc(v_trunc, v_now), v_step) AS g(b)
    LEFT JOIN (
      SELECT date_trunc(v_trunc, i.measured_at) AS bucket,
             count(*)                  AS cnt,
             count(DISTINCT i.user_id) AS drivers
      FROM inspections i
      JOIN vehicles v ON v.id = i.vehicle_id
      WHERE v.company_id = v_company AND i.measured_at >= v_start
      GROUP BY 1
    ) c ON c.bucket = g.b
  ) t;

  RETURN jsonb_build_object(
    'cadence', CASE v_trunc WHEN 'day' THEN 'daily' WHEN 'week' THEN 'weekly' ELSE 'monthly' END,
    'periods', v_periods,
    'period_from', v_start,
    'period_to', v_now,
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
$$;

REVOKE ALL ON FUNCTION public.get_driver_compliance(text, integer) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.get_driver_compliance(text, integer) TO authenticated;
