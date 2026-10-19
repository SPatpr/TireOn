-- =============================================================
-- ÜTEMEZHETŐ JELENTÉSEK (napi / heti / havi)
--
-- Tématerv-pont: "Ütemezhető jelentések általános abroncs állapotokról,
-- alkalmazottak milyen rendszerességgel töltik fel az adatokat (napi,
-- heti, havi) az alkalmazáson belül jelenik meg és emailben is külön
-- elküldhető, vezetőnek."
--
-- Két, SZÁNDÉKOSAN szétválasztott dolog:
--   1) A jelentés ELKÉSZÜL és eltárolódik (reports tábla) – ez adja az
--      "alkalmazáson belül megjelenik" részt. Nem igényel semmilyen
--      külső szolgáltatást, mindig működik.
--   2) A jelentés E-MAILBEN is kimehet – ez külön lépés, külső
--      szolgáltatóval (Resend). Ha nincs konfigurálva, a jelentés
--      attól még elkészül és látszik az appban.
--
-- Lánc:
--   pg_cron (naponta 05:00 UTC)
--     → run_scheduled_reports()   – melyik cégnek esedékes ma?
--       → generate_report_for()   – payload összeállítása + reports sor
--         → net.http_post → send-report-email Edge Function (ha van címzett)
--
-- Kézi út (az appból): generate_report() RPC → majd a send-report-email
-- Edge Function hívása a felhasználó saját tokenjével.
-- =============================================================

-- ─────────────────────────────────────────────────────────────
-- 1) ABRONCS-ÁLLAPOT BESOROLÁS – EGY igazságforrás
--
-- A küszöbök eddig 3 helyen voltak beégetve (tireConfig.js,
-- notify_tire_threshold, get_fleet_analytics). Az új kód MÁR ezt hívja.
-- TODO: a get_fleet_analytics() is erre álljon át egy külön lépésben,
--       hogy a duplikáció teljesen megszűnjön.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.tire_wear_status(
  p_type text,
  p_mm   numeric,
  p_bar  numeric
)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $fn$
  SELECT CASE
    WHEN (p_mm IS NOT NULL AND p_mm <= (CASE WHEN p_type = 'truck' THEN 4 WHEN p_type = 'car' THEN 1.6 ELSE 3 END))
      OR (p_bar IS NOT NULL AND p_bar <= (CASE WHEN p_type = 'car' THEN 1.8 ELSE 6.0 END))
      THEN 'critical'
    WHEN (p_mm IS NOT NULL AND p_mm < (CASE WHEN p_type = 'truck' THEN 12 WHEN p_type = 'car' THEN 6 ELSE 10 END))
      OR (p_bar IS NOT NULL AND p_bar < (CASE WHEN p_type = 'car' THEN 2.6 ELSE 8.5 END))
      THEN 'warning'
    ELSE 'good'
  END;
$fn$;

-- ─────────────────────────────────────────────────────────────
-- 2) ÜTEMEZÉS-BEÁLLÍTÁS cégenként
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.report_schedules (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id       integer NOT NULL UNIQUE REFERENCES public.companies(id) ON DELETE CASCADE,
  cadence          text    NOT NULL DEFAULT 'weekly'
                     CHECK (cadence IN ('daily','weekly','monthly')),
  enabled          boolean NOT NULL DEFAULT false,
  email_recipients text[]  NOT NULL DEFAULT '{}',
  last_run_at      timestamptz,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.report_schedules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "report_schedules_select_management" ON public.report_schedules;
CREATE POLICY "report_schedules_select_management" ON public.report_schedules
FOR SELECT TO authenticated
USING (
  company_id = public.current_company_id()
  AND EXISTS (SELECT 1 FROM public.profiles p
              WHERE p.id = (SELECT auth.uid())
                AND p.role = ANY (ARRAY['owner'::user_role,'admin'::user_role,'manager'::user_role]))
);

-- Az ütemezést csak a tulajdonos állíthatja (mint a többi cég-szintű beállítást)
DROP POLICY IF EXISTS "report_schedules_write_owner" ON public.report_schedules;
CREATE POLICY "report_schedules_write_owner" ON public.report_schedules
FOR ALL TO authenticated
USING (
  company_id = public.current_company_id()
  AND EXISTS (SELECT 1 FROM public.profiles p
              WHERE p.id = (SELECT auth.uid()) AND p.role = 'owner'::user_role)
)
WITH CHECK (
  company_id = public.current_company_id()
  AND EXISTS (SELECT 1 FROM public.profiles p
              WHERE p.id = (SELECT auth.uid()) AND p.role = 'owner'::user_role)
);

-- ─────────────────────────────────────────────────────────────
-- 3) AZ ELKÉSZÜLT JELENTÉSEK
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.reports (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  cadence      text    NOT NULL CHECK (cadence IN ('daily','weekly','monthly')),
  period_from  timestamptz NOT NULL,
  period_to    timestamptz NOT NULL,
  payload      jsonb   NOT NULL,
  source       text    NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','scheduled')),
  generated_by uuid    REFERENCES public.profiles(id) ON DELETE SET NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  emailed_at   timestamptz,
  emailed_to   text[]
);

CREATE INDEX IF NOT EXISTS idx_reports_company_generated
  ON public.reports(company_id, generated_at DESC);

ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

-- Olvasás: a cég vezetése. ÍRÁS-policy SZÁNDÉKOSAN NINCS – jelentést csak
-- a SECURITY DEFINER generátor vagy az Edge Function (service_role) hoz
-- létre, így a kliens nem tud hamis jelentést beszúrni vagy "elküldve"
-- állapotot hazudni.
DROP POLICY IF EXISTS "reports_select_management" ON public.reports;
CREATE POLICY "reports_select_management" ON public.reports
FOR SELECT TO authenticated
USING (
  company_id = public.current_company_id()
  AND EXISTS (SELECT 1 FROM public.profiles p
              WHERE p.id = (SELECT auth.uid())
                AND p.role = ANY (ARRAY['owner'::user_role,'admin'::user_role,'manager'::user_role]))
);

-- ─────────────────────────────────────────────────────────────
-- 4) A JELENTÉS TARTALMA
--
-- FONTOS értelmezés (a jelentésben is ki van írva):
--   • a flotta-állapot PILLANATKÉP (a mostani abroncsértékek),
--   • az aktivitás és az adatfeltöltési fegyelem az IDŐSZAKRA vonatkozik.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.build_report_payload(
  p_company_id integer,
  p_cadence    text,
  p_from       timestamptz,
  p_to         timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_company_name text;
  v_vehicles   integer := 0;
  v_total      integer := 0;
  v_good       integer := 0;
  v_warning    integer := 0;
  v_critical   integer := 0;
  v_damaged    integer := 0;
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

  SELECT count(*) INTO v_vehicles FROM vehicles WHERE company_id = p_company_id;

  -- ── FLOTTA-ÁLLAPOT (pillanatkép) ──
  WITH classified AS (
    SELECT t.id, t.position, t.current_mm, t.current_bar, t.has_damage,
           ve.plate_number, ve.type::text AS vtype,
           public.tire_wear_status(ve.type::text, t.current_mm, t.current_bar) AS wear
    FROM tires t
    JOIN vehicles ve ON ve.id = t.vehicle_id
    WHERE t.company_id = p_company_id AND t.status = 'mounted'
  )
  SELECT count(*),
         count(*) FILTER (WHERE wear = 'good'),
         count(*) FILTER (WHERE wear = 'warning'),
         count(*) FILTER (WHERE wear = 'critical'),
         count(*) FILTER (WHERE has_damage IS TRUE)
  INTO v_total, v_good, v_warning, v_critical, v_damaged
  FROM classified;

  IF v_total > 0 THEN
    v_health := GREATEST(0, LEAST(100,
      round(((v_good::numeric + v_warning * 0.5) / v_total) * 100) - v_damaged * 2));
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(c) ORDER BY c.mm NULLS LAST), '[]'::jsonb)
  INTO v_crit_list
  FROM (
    SELECT ve.plate_number AS plate, t.position, t.current_mm AS mm, t.current_bar AS bar,
           t.has_damage,
           CASE WHEN t.has_damage THEN 'Sérült abroncs'
                WHEN t.current_bar IS NOT NULL
                     AND t.current_bar <= (CASE WHEN ve.type = 'car' THEN 1.8 ELSE 6.0 END)
                  THEN 'Alacsony nyomás'
                ELSE 'Kritikus profilmélység' END AS reason
    FROM tires t
    JOIN vehicles ve ON ve.id = t.vehicle_id
    WHERE t.company_id = p_company_id AND t.status = 'mounted'
      AND (t.has_damage IS TRUE
           OR public.tire_wear_status(ve.type::text, t.current_mm, t.current_bar) = 'critical')
    LIMIT 15
  ) c;

  -- ── AKTIVITÁS AZ IDŐSZAKBAN ──
  SELECT count(*) INTO v_insp
  FROM inspections i JOIN vehicles ve ON ve.id = i.vehicle_id
  WHERE ve.company_id = p_company_id
    AND i.measured_at >= p_from::timestamp AND i.measured_at < p_to::timestamp;

  SELECT count(*) INTO v_damage_ev
  FROM tire_history th JOIN vehicles ve ON ve.id = th.vehicle_id
  WHERE ve.company_id = p_company_id
    AND th.action IN ('damage_reported','photo_added')
    AND th.event_date >= p_from::timestamp AND th.event_date < p_to::timestamp;

  SELECT count(*) INTO v_reminders
  FROM notification_log nl
  WHERE nl.company_id = p_company_id AND nl.kind = 'missing_upload'
    AND nl.sent_at >= p_from AND nl.sent_at < p_to;

  -- ── ADATFELTÖLTÉSI FEGYELEM AZ IDŐSZAKBAN ──
  WITH staff AS (
    SELECT p.id, p.full_name::text AS name, p.role::text AS role
    FROM profiles p
    WHERE p.company_id = p_company_id
      AND COALESCE(p.status,'active') = 'active'
      AND (p.role = 'driver' OR EXISTS (
            SELECT 1 FROM inspections i JOIN vehicles ve ON ve.id = i.vehicle_id
            WHERE i.user_id = p.id AND ve.company_id = p_company_id
              AND i.measured_at >= p_from::timestamp AND i.measured_at < p_to::timestamp))
  ),
  win AS (
    SELECT i.user_id, count(*)::int AS cnt,
           count(DISTINCT date_trunc('day', i.measured_at))::int AS days_active
    FROM inspections i JOIN vehicles ve ON ve.id = i.vehicle_id
    WHERE ve.company_id = p_company_id
      AND i.measured_at >= p_from::timestamp AND i.measured_at < p_to::timestamp
    GROUP BY i.user_id
  ),
  last_up AS (
    SELECT i.user_id, max(i.measured_at) AS last_at
    FROM inspections i JOIN vehicles ve ON ve.id = i.vehicle_id
    WHERE ve.company_id = p_company_id
    GROUP BY i.user_id
  ),
  veh AS (
    SELECT DISTINCT ON (dv.profile_id) dv.profile_id, ve.plate_number::text AS plate
    FROM driver_vehicles dv JOIN vehicles ve ON ve.id = dv.vehicle_id
    WHERE ve.company_id = p_company_id
    ORDER BY dv.profile_id, dv.created_at DESC
  ),
  staff_rows AS (
    SELECT s.name AS full_name, s.role, veh.plate,
           COALESCE(w.cnt, 0)         AS inspection_count,
           COALESCE(w.days_active, 0) AS days_active,
           l.last_at                  AS last_upload,
           CASE WHEN l.last_at IS NULL THEN NULL
                ELSE floor(EXTRACT(EPOCH FROM (now()::timestamp - l.last_at)) / 86400)::int
           END AS days_since_last
    FROM staff s
    LEFT JOIN win     w ON w.user_id = s.id
    LEFT JOIN last_up l ON l.user_id = s.id
    LEFT JOIN veh       ON veh.profile_id = s.id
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
    'fleet',    jsonb_build_object(
      'vehicles',      v_vehicles,
      'mounted_tires', v_total,
      'health_score',  v_health,
      'status', jsonb_build_object(
        'good', v_good, 'warning', v_warning, 'critical', v_critical, 'damaged', v_damaged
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
$fn$;

-- ─────────────────────────────────────────────────────────────
-- 5) IDŐSZAK-HATÁROK
-- A jelentés mindig a LEZÁRT előző időszakot fedi le (a "tegnapi nap",
-- a "múlt hét", a "múlt hónap") – így nem egy félig kész időszakról szól.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.report_period(p_cadence text, p_now timestamptz DEFAULT now())
RETURNS TABLE (period_from timestamptz, period_to timestamptz)
LANGUAGE sql
STABLE
AS $fn$
  SELECT
    CASE p_cadence
      WHEN 'daily'   THEN date_trunc('day',   p_now) - interval '1 day'
      WHEN 'weekly'  THEN date_trunc('week',  p_now) - interval '1 week'
      ELSE                date_trunc('month', p_now) - interval '1 month'
    END,
    CASE p_cadence
      WHEN 'daily'   THEN date_trunc('day',   p_now)
      WHEN 'weekly'  THEN date_trunc('week',  p_now)
      ELSE                date_trunc('month', p_now)
    END;
$fn$;

-- ─────────────────────────────────────────────────────────────
-- 6) JELENTÉS KÉSZÍTÉSE – KÉZI (appból) és ÜTEMEZETT (cron) út
-- ─────────────────────────────────────────────────────────────

-- Belső: adott cégre elkészíti és eltárolja a jelentést, visszaadja az id-t
CREATE OR REPLACE FUNCTION public.generate_report_for(
  p_company_id integer,
  p_cadence    text,
  p_source     text DEFAULT 'scheduled',
  p_by         uuid DEFAULT NULL
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_from timestamptz;
  v_to   timestamptz;
  v_id   bigint;
BEGIN
  SELECT rp.period_from, rp.period_to INTO v_from, v_to FROM public.report_period(p_cadence) rp;

  INSERT INTO reports (company_id, cadence, period_from, period_to, payload, source, generated_by)
  VALUES (
    p_company_id, p_cadence, v_from, v_to,
    public.build_report_payload(p_company_id, p_cadence, v_from, v_to),
    p_source, p_by
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$fn$;

-- Kézi indítás az appból (cégvezetés). A cég a HÍVÓ profiljából jön,
-- paraméterként nem adható meg – így más cégére nem lehet jelentést kérni.
CREATE OR REPLACE FUNCTION public.generate_report(p_cadence text DEFAULT 'weekly')
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_uid     uuid := auth.uid();
  v_company integer;
  v_role    user_role;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Nem vagy bejelentkezve!';
  END IF;
  IF p_cadence NOT IN ('daily','weekly','monthly') THEN
    RAISE EXCEPTION 'Ismeretlen ütem: % (daily | weekly | monthly)', p_cadence;
  END IF;

  SELECT company_id, role INTO v_company, v_role FROM profiles WHERE id = v_uid;
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Nincs cég rendelve a fiókhoz!';
  END IF;
  IF v_role NOT IN ('owner','admin','manager') THEN
    RAISE EXCEPTION 'Jelentést csak a cégvezetés készíthet!';
  END IF;

  RETURN public.generate_report_for(v_company, p_cadence, 'manual', v_uid);
END;
$fn$;

REVOKE ALL ON FUNCTION public.build_report_payload(integer, text, timestamptz, timestamptz)
  FROM anon, authenticated, public;
REVOKE ALL ON FUNCTION public.generate_report_for(integer, text, text, uuid)
  FROM anon, authenticated, public;
REVOKE ALL ON FUNCTION public.generate_report(text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.generate_report(text) TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 7) AZ ÜTEMEZETT FUTÁS
-- Naponta fut, de cégenként csak akkor dolgozik, ha az adott ütem MA
-- esedékes: napi → minden nap, heti → hétfőn, havi → a hónap 1-jén.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.run_scheduled_reports()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  r          record;
  v_id       bigint;
  v_made     integer := 0;
  v_emailed  integer := 0;
  v_url      text;
  v_key      text;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'edge_base_url';
  SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'edge_service_key';

  FOR r IN
    SELECT s.company_id, s.cadence, s.email_recipients
    FROM report_schedules s
    WHERE s.enabled
      AND (
        s.cadence = 'daily'
        OR (s.cadence = 'weekly'  AND EXTRACT(ISODOW FROM now()) = 1)
        OR (s.cadence = 'monthly' AND EXTRACT(DAY    FROM now()) = 1)
      )
      -- ugyanarra az időszakra ne készüljön kétszer
      AND NOT EXISTS (
        SELECT 1 FROM reports rp
        WHERE rp.company_id = s.company_id
          AND rp.cadence = s.cadence
          AND rp.period_from = (SELECT pp.period_from FROM public.report_period(s.cadence) pp)
      )
  LOOP
    v_id := public.generate_report_for(r.company_id, r.cadence, 'scheduled', NULL);
    v_made := v_made + 1;

    UPDATE report_schedules SET last_run_at = now() WHERE company_id = r.company_id;

    -- E-mail csak akkor, ha van címzett ÉS be van állítva a Vault-kulcs.
    -- Ennek hiányában a jelentés akkor is elkészül és látszik az appban.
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
$fn$;

REVOKE ALL ON FUNCTION public.run_scheduled_reports() FROM anon, authenticated, public;

-- ─────────────────────────────────────────────────────────────
-- 8) ÜTEMEZÉS – naponta 05:00 UTC (a vezető reggelre megkapja)
-- ─────────────────────────────────────────────────────────────
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'run-scheduled-reports';

SELECT cron.schedule(
  'run-scheduled-reports',
  '0 5 * * *',
  $job$SELECT public.run_scheduled_reports();$job$
);
