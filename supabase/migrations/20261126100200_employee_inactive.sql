-- =============================================================
-- DOLGOZÓ INAKTIVÁLÁSA TÖRLÉS HELYETT (FIX-49)
--
-- User döntése 2026-11-26: a dolgozót nem töröljük, hanem INAKTÍV státuszba
-- tesszük; egy MÁSIK cég ugyanazzal az e-mail címmel felveheti (a fiók akkor
-- átkerül az új céghez – ezt az invite-employee Edge Function végzi).
--
-- Az inaktiválást a manage-employee Edge Function végzi (service role):
-- státusz = 'inactive', a belépés letiltása (auth ban), a jármű-hozzárendelések
-- és a push tokenek törlése. A mérései és az előzményei megmaradnak.
--
-- Ez a migráció:
--   1) profiles.status: csak 'active' | 'inactive', kötelező;
--   2) a státuszt csak nálad alacsonyabb rangú, saját cégbeli munkatársnál
--      módosíthatod (magadét nem – a profil saját-írási joga mellett ez kell);
--   3) védőháló a még érvényes munkamenetre (≤ 1 óra a tiltás után):
--      inaktív felhasználónál a cég-azonosító -1, a rang 0 → az RLS semmit
--      nem enged. NEM NULL: a NULL a regisztrációs ágakat nyitná meg!
--   4) a megfelelés-kimutatásból kimarad az inaktív sofőr;
--   5) admin_find_user_by_email – csak a service role hívhatja (meghíváshoz).
-- =============================================================

-- 1) Státusz
UPDATE public.profiles SET status = 'active' WHERE status IS NULL;
ALTER TABLE public.profiles
  ALTER COLUMN status SET DEFAULT 'active',
  ALTER COLUMN status SET NOT NULL,
  ADD CONSTRAINT profiles_status_check CHECK (status IN ('active', 'inactive'));

-- 2) Jogosultság-emelés elleni trigger kiegészítése a státusszal
CREATE OR REPLACE FUNCTION public.prevent_profile_priv_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_actor      uuid := auth.uid();
  v_actor_rank integer;
  v_actor_comp integer;
BEGIN
  -- Szerver-oldali (service_role / cron) művelet: nincs bejelentkezett user
  IF v_actor IS NULL THEN
    RETURN NEW;
  END IF;

  -- Csak a szerepkör, a cég vagy a státusz változása érdekes
  IF NEW.role IS NOT DISTINCT FROM OLD.role
     AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id
     AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  -- Státusz: a saját fiókodét nem, másét csak a nálad alacsonyabb rangúnál
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.id = v_actor THEN
      RAISE EXCEPTION 'A saját státuszodat nem módosíthatod!';
    END IF;
    SELECT company_id, public.role_rank(role) INTO v_actor_comp, v_actor_rank
    FROM profiles WHERE id = v_actor;
    IF v_actor_comp IS NULL OR v_actor_comp IS DISTINCT FROM OLD.company_id
       OR public.role_rank(OLD.role) >= v_actor_rank THEN
      RAISE EXCEPTION 'Csak a nálad alacsonyabb szintű munkatárs státuszát módosíthatod!';
    END IF;
    IF NEW.role IS NOT DISTINCT FROM OLD.role
       AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id THEN
      RETURN NEW;
    END IF;
  END IF;

  -- Regisztráció: a még céghez nem tartozó profil beállíthatja magát
  IF OLD.company_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- A tulajdonos-átadás dedikált úton történik (az állítja be ezt a jelzőt)
  IF current_setting('app.allow_owner_transfer', true) = 'on' THEN
    RETURN NEW;
  END IF;

  SELECT company_id, public.role_rank(role) INTO v_actor_comp, v_actor_rank
  FROM profiles WHERE id = v_actor;

  IF v_actor_comp IS NULL OR v_actor_comp <> OLD.company_id THEN
    RAISE EXCEPTION 'Csak a saját céged tagjainak szerepkörét módosíthatod!';
  END IF;

  -- Cégek közti mozgatás nem megengedett
  IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    RAISE EXCEPTION 'A cég módosítása nem engedélyezett!';
  END IF;

  -- Saját szerepkör módosítása tilos (önmagad előléptetése)
  IF NEW.id = v_actor THEN
    RAISE EXCEPTION 'A saját szerepkörödet nem módosíthatod!';
  END IF;

  -- Csak nálad alacsonyabb rangú embert, és csak nálad alacsonyabb rangra
  IF public.role_rank(OLD.role) >= v_actor_rank THEN
    RAISE EXCEPTION 'Nem módosíthatod a veled azonos vagy magasabb szintű munkatárs szerepkörét!';
  END IF;
  IF public.role_rank(NEW.role) >= v_actor_rank THEN
    RAISE EXCEPTION 'Nem adhatsz a sajátoddal azonos vagy magasabb szerepkört!';
  END IF;

  RETURN NEW;
END;
$function$;

-- 3) Védőháló: inaktív felhasználó → cég -1, rang 0 (NEM NULL!)
CREATE OR REPLACE FUNCTION public.current_company_id()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT CASE WHEN status = 'inactive' THEN -1 ELSE company_id END
  FROM public.profiles WHERE id = auth.uid();
$function$;

CREATE OR REPLACE FUNCTION public.get_my_company_id()
RETURNS bigint
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT CASE WHEN status = 'inactive' THEN -1 ELSE company_id END
  FROM public.profiles WHERE id = (SELECT auth.uid());
$function$;

CREATE OR REPLACE FUNCTION public.my_rank()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT COALESCE(
    (SELECT CASE WHEN status = 'inactive' THEN 0 ELSE public.role_rank(role) END
     FROM profiles WHERE id = (SELECT auth.uid())),
    0);
$function$;

-- 4) Megfelelés: az inaktív sofőr kimarad (egyetlen sor változik: staff CTE)
CREATE OR REPLACE FUNCTION public.get_driver_compliance(p_cadence text DEFAULT 'daily'::text, p_periods integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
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

  WITH company_insp AS (
    SELECT i.user_id, i.measured_at
    FROM inspections i
    JOIN vehicles v ON v.id = i.vehicle_id
    WHERE v.company_id = v_company AND i.user_id IS NOT NULL
  ),
  staff AS (
    SELECT p.id, p.full_name, p.role, p.avatar_url, p.phone_number
    FROM profiles p
    WHERE p.company_id = v_company
      AND p.status = 'active'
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
    SELECT ci.user_id, max(ci.measured_at) AS last_at
    FROM company_insp ci
    GROUP BY ci.user_id
  ),
  veh AS (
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
$function$;

-- 5) Meghíváshoz: létező fiók keresése e-mail alapján (csak service role)
CREATE OR REPLACE FUNCTION public.admin_find_user_by_email(p_email text)
RETURNS TABLE (user_id uuid, company_id integer, status text, role user_role, has_profile boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT u.id, p.company_id, p.status::text, p.role, (p.id IS NOT NULL)
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE lower(u.email) = lower(btrim(p_email))
  LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.admin_find_user_by_email(text) FROM anon, authenticated, public;
GRANT EXECUTE ON FUNCTION public.admin_find_user_by_email(text) TO service_role;
