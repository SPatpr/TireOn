-- =============================================================
-- JELENTÉSEK: MANAGER-HATÓKÖR (FIX-52) + IDŐSZAK VÉGI ÁLLAPOT (FIX-55)
-- user döntése 2026-11-28
--
-- FIX-52 (1A, 2A):
--   • A manager jelentése csak a SAJÁT járműveit (driver_vehicles), az
--     azokon lévő abroncsokat és az azokhoz rendelt sofőröket tartalmazza.
--     Jármű-hozzárendelés nélküli managernél a teljes cég (mint máshol).
--   • reports.scope_profile_id: kinek a hatókörével készült (NULL = céges).
--     A manager CSAK a saját (scope_profile_id = ő) jelentéseit látja; a
--     céges (ütemezett, owner/admin által készített, és a régi manager-)
--     jelentéseket csak az owner és az admin.
-- FIX-55 (3A, 4):
--   • A flotta-állapot az IDŐSZAK VÉGÉN (period_to) érvényes állapot:
--     – melyik abroncs volt akkor felszerelve, és melyik járművön/pozíción
--       (tire_history: mounted/registered/rotated/stock_out/stock_in; ha egy
--       abroncsnak nincs előzménye, a mostani helye – ha már létezett);
--     – az értékek a period_to előtti utolsó mérésből (inspections);
--     – amelyik abroncsot period_to-ig nem mérték: külön „nem mért” csoport,
--       nem számít a jó/korrigálandó/kritikus számokba és az egészségbe.
--   • A régi jelentések tartalma változatlan (a payload el van mentve).
-- Igazítás a H csoporthoz (FIX-23/51/63): az adatfeltöltési rész csak az
--   aktív sofőröket tartalmazza, egy bejelentés = egy (akárhány kerék), a
--   napok budapesti naptári napok, a period_to-hoz viszonyítva. Az aktivitás
--   „mérés” száma is bejelentésben értendő.
-- A payload új mezői: scope, fleet.as_of = 'period_end', fleet.status.unmeasured.
-- =============================================================

-- ── 1) Hatókör oszlop + olvasási szabály ─────────────────────────
ALTER TABLE public.reports
  ADD COLUMN IF NOT EXISTS scope_profile_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE;

DROP POLICY IF EXISTS "reports_select_management" ON public.reports;
CREATE POLICY "reports_select_management" ON public.reports
FOR SELECT TO authenticated
USING (
  company_id = public.current_company_id()
  AND (
    public.my_rank() >= 3                                         -- owner, admin
    OR (public.my_rank() = 2 AND scope_profile_id = (SELECT auth.uid()))  -- manager: a sajátja
  )
);

-- ── 2) A jelentés tartalma ───────────────────────────────────────
DROP FUNCTION IF EXISTS public.build_report_payload(integer, text, timestamptz, timestamptz);

CREATE OR REPLACE FUNCTION public.build_report_payload(
  p_company_id    integer,
  p_cadence       text,
  p_from          timestamptz,
  p_to            timestamptz,
  p_scope_profile uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE SECURITY DEFINER   -- ideiglenes táblát ír
SET search_path TO 'public'
AS $function$
DECLARE
  v_tz         constant text := 'Europe/Budapest';
  v_from_utc   timestamp := p_from AT TIME ZONE 'UTC';   -- inspections/tire_history: időzóna nélküli UTC
  v_to_utc     timestamp := p_to   AT TIME ZONE 'UTC';
  v_to_local   timestamp := p_to   AT TIME ZONE v_tz;
  v_company_name text;
  v_scoped     boolean := false;
  v_vids       integer[];
  v_dids       uuid[];
  v_vehicles   integer := 0;
  v_total      integer := 0;
  v_good       integer := 0;
  v_warning    integer := 0;
  v_critical   integer := 0;
  v_damaged    integer := 0;
  v_unmeasured integer := 0;
  v_health     integer := 100;
  v_crit_list  jsonb;
  v_staff      jsonb;
  v_staff_n    integer := 0;
  v_active_n   integer := 0;
  v_insp       integer := 0;
  v_damage_ev  integer := 0;
  v_reminders  integer := 0;
BEGIN
  SELECT official_name INTO v_company_name FROM companies WHERE id = p_company_id;

  -- Hatókör: manager jármű-hozzárendeléssel → csak a saját járművei
  IF p_scope_profile IS NOT NULL THEN
    v_scoped := EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.id = p_scope_profile AND p.company_id = p_company_id AND p.role = 'manager')
      AND EXISTS (SELECT 1 FROM driver_vehicles WHERE profile_id = p_scope_profile);
  END IF;

  v_vids := ARRAY(
    SELECT v.id FROM vehicles v
    WHERE v.company_id = p_company_id
      AND (NOT v_scoped OR EXISTS (SELECT 1 FROM driver_vehicles dv
                                   WHERE dv.profile_id = p_scope_profile AND dv.vehicle_id = v.id)));

  -- Sofőrök: aktív sofőr; manager-hatókörnél a járműveihez rendeltek
  v_dids := ARRAY(
    SELECT p.id FROM profiles p
    WHERE p.company_id = p_company_id AND p.status = 'active' AND p.role = 'driver'
      AND (NOT v_scoped OR EXISTS (SELECT 1 FROM driver_vehicles dv
                                   WHERE dv.profile_id = p.id AND dv.vehicle_id = ANY (v_vids))));

  SELECT count(*) INTO v_vehicles
  FROM vehicles v
  WHERE v.id = ANY (v_vids) AND (v.created_at IS NULL OR v.created_at <= p_to);

  -- ── Melyik abroncs hol volt az időszak végén ──
  CREATE TEMP TABLE IF NOT EXISTS _rp_tires (
    tire_id integer, vehicle_id integer, plate text, vtype text, position text,
    mm numeric, bar numeric, has_damage boolean, measured boolean
  ) ON COMMIT DROP;
  TRUNCATE _rp_tires;

  WITH ev AS (
    SELECT th.tire_id, th.vehicle_id, th.action, th.event_date, th.id
    FROM tire_history th
    JOIN tires t ON t.id = th.tire_id AND t.company_id = p_company_id
    WHERE th.action IN ('mounted','registered','rotated','stock_out','stock_in')
  ),
  last_before AS (
    SELECT DISTINCT ON (tire_id) tire_id, vehicle_id, action
    FROM ev WHERE event_date <= v_to_utc
    ORDER BY tire_id, event_date DESC, id DESC
  ),
  first_after AS (
    SELECT DISTINCT ON (tire_id) tire_id, vehicle_id, action
    FROM ev WHERE event_date > v_to_utc
    ORDER BY tire_id, event_date ASC, id ASC
  ),
  placed AS (
    SELECT t.id AS tire_id,
           CASE
             WHEN lb.tire_id IS NOT NULL THEN
               CASE WHEN lb.action IN ('mounted','registered','rotated') THEN lb.vehicle_id END
             WHEN fa.tire_id IS NOT NULL THEN
               -- az első későbbi esemény árulja el, hol volt előtte
               CASE WHEN fa.action IN ('stock_out','rotated') THEN fa.vehicle_id END
             WHEN t.status = 'mounted' AND (t.created_at IS NULL OR t.created_at <= p_to) THEN t.vehicle_id
           END AS vehicle_id
    FROM tires t
    LEFT JOIN last_before lb ON lb.tire_id = t.id
    LEFT JOIN first_after fa ON fa.tire_id = t.id
    WHERE t.company_id = p_company_id
  ),
  measured AS (
    -- mezőnként a period_to előtti utolsó érték; a sérülés az utolsó mérésé
    SELECT pl.tire_id,
           (SELECT i.measured_tread_depth_mm FROM inspections i
             WHERE i.tire_id = pl.tire_id AND i.measured_at < v_to_utc AND i.measured_tread_depth_mm IS NOT NULL
             ORDER BY i.measured_at DESC, i.id DESC LIMIT 1) AS mm,
           (SELECT i.measured_pressure_bar FROM inspections i
             WHERE i.tire_id = pl.tire_id AND i.measured_at < v_to_utc AND i.measured_pressure_bar IS NOT NULL
             ORDER BY i.measured_at DESC, i.id DESC LIMIT 1) AS bar,
           (SELECT i.has_damage FROM inspections i
             WHERE i.tire_id = pl.tire_id AND i.measured_at < v_to_utc
             ORDER BY i.measured_at DESC, i.id DESC LIMIT 1) AS has_damage,
           EXISTS (SELECT 1 FROM inspections i
                   WHERE i.tire_id = pl.tire_id AND i.measured_at < v_to_utc) AS measured
    FROM placed pl
    WHERE pl.vehicle_id = ANY (v_vids)
  )
  INSERT INTO _rp_tires
  SELECT pl.tire_id, ve.id, ve.plate_number::text, ve.type::text,
         public.tire_position_at(pl.tire_id, ve.id, v_to_utc)::text,
         m.mm, m.bar, COALESCE(m.has_damage, false), m.measured
  FROM placed pl
  JOIN vehicles ve ON ve.id = pl.vehicle_id
  JOIN measured m  ON m.tire_id = pl.tire_id
  WHERE ve.created_at IS NULL OR ve.created_at <= p_to;

  SELECT count(*),
         count(*) FILTER (WHERE measured AND public.tire_wear_status(vtype, mm, bar) = 'good'),
         count(*) FILTER (WHERE measured AND public.tire_wear_status(vtype, mm, bar) = 'warning'),
         count(*) FILTER (WHERE measured AND public.tire_wear_status(vtype, mm, bar) = 'critical'),
         count(*) FILTER (WHERE measured AND has_damage),
         count(*) FILTER (WHERE NOT measured)
  INTO v_total, v_good, v_warning, v_critical, v_damaged, v_unmeasured
  FROM _rp_tires;

  IF v_total - v_unmeasured > 0 THEN
    v_health := GREATEST(0, LEAST(100,
      round(((v_good::numeric + v_warning * 0.5) / (v_total - v_unmeasured)) * 100) - v_damaged * 2));
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(c) ORDER BY c.mm NULLS LAST), '[]'::jsonb)
  INTO v_crit_list
  FROM (
    SELECT r.plate, r.position, r.mm, r.bar, r.has_damage,
           CASE WHEN r.has_damage THEN 'Sérült abroncs'
                WHEN r.bar IS NOT NULL
                     AND r.bar <= (CASE WHEN r.vtype = 'car' THEN 1.8 ELSE 6.0 END)
                  THEN 'Alacsony nyomás'
                ELSE 'Kritikus profilmélység' END AS reason
    FROM _rp_tires r
    WHERE r.measured
      AND (r.has_damage OR public.tire_wear_status(r.vtype, r.mm, r.bar) = 'critical')
    ORDER BY r.mm NULLS LAST
    LIMIT 15
  ) c;

  -- ── Aktivitás az időszakban (a hatókör járművein) ──
  SELECT count(DISTINCT COALESCE(i.inspection_session_id::text, i.vehicle_id::text || '|' || i.measured_at::text))
  INTO v_insp
  FROM inspections i
  WHERE i.vehicle_id = ANY (v_vids)
    AND i.measured_at >= v_from_utc AND i.measured_at < v_to_utc;

  SELECT count(*) INTO v_damage_ev
  FROM tire_history th
  WHERE th.vehicle_id = ANY (v_vids)
    AND th.action IN ('damage_reported','photo_added')
    AND th.event_date >= v_from_utc AND th.event_date < v_to_utc;

  SELECT count(*) INTO v_reminders
  FROM notification_log nl
  WHERE nl.company_id = p_company_id AND nl.kind = 'missing_upload'
    AND (NOT v_scoped OR nl.profile_id = ANY (v_dids))
    AND nl.sent_at >= p_from AND nl.sent_at < p_to;

  -- ── Adatfeltöltési fegyelem: aktív sofőrök, a period_to-ig ──
  WITH ins AS (
    SELECT i.user_id, i.measured_at,
           (i.measured_at AT TIME ZONE 'UTC') AT TIME ZONE v_tz AS local_at,
           COALESCE(i.inspection_session_id::text, i.vehicle_id::text || '|' || i.measured_at::text) AS report_key
    FROM inspections i
    JOIN vehicles ve ON ve.id = i.vehicle_id
    WHERE ve.company_id = p_company_id
      AND i.user_id = ANY (v_dids)
      AND i.measured_at < v_to_utc
  ),
  win AS (
    SELECT user_id, count(DISTINCT report_key)::int AS cnt,
           count(DISTINCT local_at::date)::int AS days_active
    FROM ins WHERE measured_at >= v_from_utc
    GROUP BY user_id
  ),
  last_up AS (
    SELECT user_id, max(measured_at) AS last_at, max(local_at) AS last_local
    FROM ins GROUP BY user_id
  ),
  veh AS (
    SELECT DISTINCT ON (dv.profile_id) dv.profile_id, ve.plate_number::text AS plate
    FROM driver_vehicles dv JOIN vehicles ve ON ve.id = dv.vehicle_id
    WHERE ve.company_id = p_company_id
      AND (NOT v_scoped OR ve.id = ANY (v_vids))
    ORDER BY dv.profile_id, dv.created_at DESC
  ),
  staff_rows AS (
    SELECT p.full_name::text AS full_name, p.role::text AS role, veh.plate,
           COALESCE(w.cnt, 0)         AS inspection_count,
           COALESCE(w.days_active, 0) AS days_active,
           l.last_at                  AS last_upload,
           CASE WHEN l.last_local IS NULL THEN NULL
                ELSE (v_to_local::date - l.last_local::date)
           END AS days_since_last
    FROM profiles p
    LEFT JOIN win     w ON w.user_id = p.id
    LEFT JOIN last_up l ON l.user_id = p.id
    LEFT JOIN veh       ON veh.profile_id = p.id
    WHERE p.id = ANY (v_dids)
  )
  SELECT jsonb_agg(row_to_json(r) ORDER BY r.inspection_count ASC, r.full_name ASC),
         count(*)::int,
         (count(*) FILTER (WHERE r.inspection_count > 0))::int
  INTO v_staff, v_staff_n, v_active_n
  FROM staff_rows r;

  RETURN jsonb_build_object(
    'company',  jsonb_build_object('id', p_company_id, 'name', v_company_name),
    'cadence',  p_cadence,
    'period',   jsonb_build_object('from', p_from, 'to', p_to),
    'scope',    jsonb_build_object(
      'type',     CASE WHEN v_scoped THEN 'manager' ELSE 'company' END,
      'vehicles', v_vehicles
    ),
    'fleet',    jsonb_build_object(
      'as_of',         'period_end',
      'vehicles',      v_vehicles,
      'mounted_tires', v_total,
      'health_score',  v_health,
      'status', jsonb_build_object(
        'good', v_good, 'warning', v_warning, 'critical', v_critical,
        'damaged', v_damaged, 'unmeasured', v_unmeasured
      ),
      'critical_list', COALESCE(v_crit_list, '[]'::jsonb)
    ),
    'activity', jsonb_build_object(
      'inspections',    v_insp,
      'damage_events',  v_damage_ev,
      'reminders_sent', v_reminders
    ),
    'compliance', jsonb_build_object(
      'staff',        v_staff_n,
      'active_staff', v_active_n,
      'silent_staff', v_staff_n - v_active_n,
      'rows',         COALESCE(v_staff, '[]'::jsonb)
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.build_report_payload(integer, text, timestamptz, timestamptz, uuid) FROM anon, authenticated, public;

-- ── 3) Készítés: a hatókör átadása ───────────────────────────────
DROP FUNCTION IF EXISTS public.generate_report_for(integer, text, text, uuid);

CREATE OR REPLACE FUNCTION public.generate_report_for(
  p_company_id    integer,
  p_cadence       text,
  p_source        text DEFAULT 'scheduled',
  p_by            uuid DEFAULT NULL,
  p_scope_profile uuid DEFAULT NULL
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_from timestamptz;
  v_to   timestamptz;
  v_id   bigint;
BEGIN
  SELECT rp.period_from, rp.period_to INTO v_from, v_to FROM public.report_period(p_cadence) rp;

  INSERT INTO reports (company_id, cadence, period_from, period_to, payload, source, generated_by, scope_profile_id)
  VALUES (
    p_company_id, p_cadence, v_from, v_to,
    public.build_report_payload(p_company_id, p_cadence, v_from, v_to, p_scope_profile),
    p_source, p_by, p_scope_profile
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.generate_report_for(integer, text, text, uuid, uuid) FROM anon, authenticated, public;

-- Kézi készítés az appból: a manager jelentése a saját hatókörével készül
CREATE OR REPLACE FUNCTION public.generate_report(p_cadence text DEFAULT 'weekly'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid     uuid := auth.uid();
  v_company integer;
  v_role    user_role;
  v_status  text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Nem vagy bejelentkezve!';
  END IF;
  IF p_cadence NOT IN ('daily','weekly','monthly') THEN
    RAISE EXCEPTION 'Ismeretlen ütem: % (daily | weekly | monthly)', p_cadence;
  END IF;

  SELECT company_id, role, status::text INTO v_company, v_role, v_status FROM profiles WHERE id = v_uid;
  IF v_company IS NULL OR v_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Nincs cég rendelve a fiókhoz!';
  END IF;
  IF v_role NOT IN ('owner','admin','manager') THEN
    RAISE EXCEPTION 'Jelentést csak a cégvezetés készíthet!';
  END IF;

  RETURN public.generate_report_for(
    v_company, p_cadence, 'manual', v_uid,
    CASE WHEN v_role = 'manager' THEN v_uid END);
END;
$function$;

-- ── 4) Ütemező: a manager saját (hatókörös) jelentése ne akassza meg ──
--    a céges ütemezett jelentést (korábban bármely azonos időszakú jelentés
--    megakasztotta). Egyéb változás nincs.
CREATE OR REPLACE FUNCTION public.run_scheduled_reports()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r          record;
  v_id       bigint;
  v_made     integer := 0;
  v_emailed  integer := 0;
  v_url      text;
  v_key      text;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'edge_base_url';
  -- Ha van service kulcs, azt használjuk; egyébként az anon kulcsot
  SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'edge_service_key';
  IF v_key IS NULL THEN
    SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'edge_anon_key';
  END IF;

  FOR r IN
    SELECT s.company_id, s.cadence, s.email_recipients
    FROM report_schedules s
    WHERE s.enabled
      AND (
        s.cadence = 'daily'
        OR (s.cadence = 'weekly'  AND EXTRACT(ISODOW FROM now()) = 1)
        OR (s.cadence = 'monthly' AND EXTRACT(DAY    FROM now()) = 1)
      )
      AND NOT EXISTS (
        SELECT 1 FROM reports rp
        WHERE rp.company_id = s.company_id
          AND rp.cadence = s.cadence
          AND rp.scope_profile_id IS NULL
          AND rp.period_from = (SELECT pp.period_from FROM public.report_period(s.cadence) pp)
      )
  LOOP
    v_id := public.generate_report_for(r.company_id, r.cadence, 'scheduled', NULL);
    v_made := v_made + 1;

    UPDATE report_schedules SET last_run_at = now() WHERE company_id = r.company_id;

    IF array_length(r.email_recipients, 1) > 0 AND v_url IS NOT NULL AND v_key IS NOT NULL THEN
      PERFORM net.http_post(
        url     := v_url || '/functions/v1/send-report-email',
        headers := jsonb_build_object(
          'Content-Type',  'application/json',
          'Authorization', 'Bearer ' || v_key
        ),
        body    := jsonb_build_object('report_id', v_id)
      );
      v_emailed := v_emailed + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('generated', v_made, 'emailed', v_emailed);
END;
$function$;
