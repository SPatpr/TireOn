-- =============================================================
-- ROADMAP #1 (Push-riasztások) + #2 (Kopás-predikció)
--
-- #1: push_tokens tábla + tire-riasztás trigger, amely a küszöb ÁTLÉPÉSEKOR
--     (nem minden mentésnél) pg_net-tel meghívja a notify-tire-alert
--     Edge Functiont. A kulcs/URL a Vaultból jön (nincs kódba égetve).
-- #2: get_fleet_analytics() RPC – az inspections idősorból kerekenként
--     lineáris kopási sebességet és várható csere-időt számol, plusz a
--     flotta-egészség pontszámot és az állapot-megoszlást.
-- =============================================================

CREATE EXTENSION IF NOT EXISTS pg_net;

-- ─────────────────────────────────────────────────────────────
-- PUSH TOKENS – Expo push tokenek eszközönként
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.push_tokens (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  profile_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  platform    text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_tokens_profile ON public.push_tokens(profile_id);

ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;

-- A felhasználó csak a SAJÁT tokenjeit kezelheti
DROP POLICY IF EXISTS "push_tokens_own" ON public.push_tokens;
CREATE POLICY "push_tokens_own" ON public.push_tokens
FOR ALL TO authenticated
USING (profile_id = (SELECT auth.uid()))
WITH CHECK (profile_id = (SELECT auth.uid()));

-- ─────────────────────────────────────────────────────────────
-- TIRE-RIASZTÁS TRIGGER
-- Csak akkor tüzel, ha a gumi ÁTLÉPTE a kritikus küszöböt (good/warning →
-- critical), vagy sérülést jelentettek – így nincs riasztás-özön minden
-- apró mentésnél. A tényleges push-küldés az Edge Functionben történik.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.notify_tire_threshold()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type      text;
  v_plate     text;
  v_crit_mm   numeric;
  v_crit_bar  numeric;
  v_was_ok    boolean;
  v_now_crit  boolean;
  v_new_dmg   boolean;
  v_url       text;
  v_key       text;
  v_reason    text;
BEGIN
  -- Csak felszerelt, járműhöz kötött gumikra
  IF NEW.vehicle_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT v.type::text, v.plate_number INTO v_type, v_plate
  FROM vehicles v WHERE v.id = NEW.vehicle_id;

  -- Küszöbök a járműtípushoz (tireConfig tükre – kritikus = legkisebb)
  v_crit_mm  := CASE WHEN v_type = 'truck' THEN 4 WHEN v_type = 'car' THEN 1.6 ELSE 3 END;
  v_crit_bar := CASE WHEN v_type = 'car' THEN 1.8 ELSE 6.0 END;

  -- Új sérülés?
  v_new_dmg := NEW.has_damage IS TRUE AND (TG_OP = 'INSERT' OR OLD.has_damage IS DISTINCT FROM TRUE);

  -- Kritikus-e MOST?
  v_now_crit := (NEW.current_mm IS NOT NULL AND NEW.current_mm <= v_crit_mm)
             OR (NEW.current_bar IS NOT NULL AND NEW.current_bar <= v_crit_bar);

  -- Volt-e KORÁBBAN NEM kritikus? (INSERT-nél nincs OLD → true)
  IF TG_OP = 'INSERT' THEN
    v_was_ok := true;
  ELSE
    v_was_ok := NOT (
      (OLD.current_mm IS NOT NULL AND OLD.current_mm <= v_crit_mm)
      OR (OLD.current_bar IS NOT NULL AND OLD.current_bar <= v_crit_bar)
    );
  END IF;

  IF (v_now_crit AND v_was_ok) THEN
    v_reason := 'critical';
  ELSIF v_new_dmg THEN
    v_reason := 'damage';
  ELSE
    RETURN NEW; -- nincs új riasztandó esemény
  END IF;

  -- Vault-konfiguráció (hiány esetén csendben kilépünk – nem blokkoljuk a mentést)
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'edge_base_url';
  SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'edge_anon_key';
  IF v_url IS NULL OR v_key IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url     := v_url || '/functions/v1/notify-tire-alert',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_key
    ),
    body    := jsonb_build_object(
      'company_id', NEW.company_id,
      'vehicle_id', NEW.vehicle_id,
      'plate', v_plate,
      'position', NEW.position,
      'reason', v_reason,
      'current_mm', NEW.current_mm,
      'current_bar', NEW.current_bar
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_tire_threshold ON public.tires;
CREATE TRIGGER trg_notify_tire_threshold
AFTER INSERT OR UPDATE OF current_mm, current_bar, has_damage ON public.tires
FOR EACH ROW EXECUTE FUNCTION public.notify_tire_threshold();

-- ─────────────────────────────────────────────────────────────
-- ROADMAP #2 – KOPÁS-PREDIKCIÓ + FLOTTA-ANALITIKA
-- Az inspections idősorból (measured_tread_depth_mm az idő függvényében)
-- kerekenként lineáris regresszióval kopási sebességet (mm/nap) becsül,
-- ebből a kritikus küszöbig hátralévő napokat és a várható csere-dátumot.
-- Visszaad egy teljes JSON-t, amit az AnalyticsScreen közvetlenül fogyaszt.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_fleet_analytics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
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
BEGIN
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Nincs cég rendelve a fiókhoz!';
  END IF;

  -- Felszerelt gumik státusz-besorolása (tireConfig küszöbök)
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

  -- Egészség-pontszám: a jó gumik súlyozott aránya (warning fél súllyal),
  -- sérülésenként -2 pont. 0..100 közé vágva.
  IF v_total = 0 THEN
    v_health := 100;
  ELSE
    v_health := GREATEST(0, LEAST(100,
      round(((v_good::numeric + v_warning * 0.5) / v_total) * 100) - v_damaged * 2
    ));
  END IF;

  -- KOPÁS-PREDIKCIÓ: kerekenként lineáris regresszió az inspections-ből.
  -- slope = regr_slope(mm, napok) → mm/nap kopás (negatív = kopik).
  WITH series AS (
    SELECT i.tire_id,
      EXTRACT(EPOCH FROM i.measured_at) / 86400.0 AS day,
      i.measured_tread_depth_mm AS mm
    FROM inspections i
    JOIN vehicles v ON v.id = i.vehicle_id
    WHERE v.company_id = v_company AND i.measured_tread_depth_mm IS NOT NULL
  ),
  rates AS (
    SELECT tire_id,
      count(*) AS pts,
      regr_slope(mm, day) AS slope_per_day
    FROM series GROUP BY tire_id HAVING count(*) >= 2
  ),
  pred AS (
    SELECT t.id, t.position, v.plate_number, v.type::text AS vtype,
      t.current_mm,
      CASE WHEN v.type = 'truck' THEN 4 WHEN v.type = 'car' THEN 1.6 ELSE 3 END AS crit_mm,
      r.slope_per_day,
      -- napok a kritikus küszöbig (csak ha ténylegesen kopik)
      CASE WHEN r.slope_per_day < -0.0001 AND t.current_mm IS NOT NULL THEN
        floor((t.current_mm - (CASE WHEN v.type = 'truck' THEN 4 WHEN v.type = 'car' THEN 1.6 ELSE 3 END))
              / abs(r.slope_per_day))
      END AS days_left
    FROM tires t
    JOIN vehicles v ON v.id = t.vehicle_id
    JOIN rates r ON r.tire_id = t.id
    WHERE t.company_id = v_company AND t.status = 'mounted'
  )
  SELECT jsonb_agg(row_to_json(x)) INTO v_upcoming FROM (
    SELECT id, position, plate_number AS plate, vtype AS vehicle_type,
      current_mm AS tread_mm,
      GREATEST(0, days_left)::int AS days_left,
      (CURRENT_DATE + (GREATEST(0, days_left) || ' days')::interval)::date AS due_date,
      round(abs(slope_per_day)::numeric, 4) AS mm_per_day,
      CASE WHEN days_left <= 30 THEN 'critical'
           WHEN days_left <= 90 THEN 'warning' ELSE 'good' END AS urgency
    FROM pred
    WHERE days_left IS NOT NULL
    ORDER BY days_left ASC
    LIMIT 10
  ) x;

  -- Leggyakoribb sérülési pontok (pozíció szerint, cégen belül)
  SELECT jsonb_agg(row_to_json(y)) INTO v_damage FROM (
    SELECT th.new_position AS position, count(*)::int AS count
    FROM tire_history th
    JOIN vehicles v ON v.id = th.vehicle_id
    WHERE v.company_id = v_company AND th.action IN ('damage_reported','photo_added')
      AND th.new_position IS NOT NULL
    GROUP BY th.new_position ORDER BY count(*) DESC LIMIT 8
  ) y;

  -- Aktuális kritikus riasztások (rendszám + pozíció)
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
$$;

REVOKE ALL ON FUNCTION public.get_fleet_analytics() FROM anon, public;
GRANT EXECUTE ON FUNCTION public.get_fleet_analytics() TO authenticated;

-- A trigger-függvény ne legyen közvetlenül REST-en hívható (advisor 0028/0029).
-- A trigger-végrehajtást ez NEM befolyásolja.
REVOKE ALL ON FUNCTION public.notify_tire_threshold() FROM anon, authenticated, public;
