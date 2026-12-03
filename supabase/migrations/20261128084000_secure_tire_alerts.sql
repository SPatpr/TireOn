-- =============================================================
-- RIASZTÁS-PUSH BIZTONSÁGA (FIX-70) + NAPLÓ (FIX-72) + FIX-95
--
-- FIX-70 (user döntése 2026-11-28, 1A + 2A):
--   Eddig a notify-tire-alert és a notify-missing-upload Edge Function bárkitől
--   elfogadta a hívást (az appban is meglévő anon kulccsal), és a riasztás
--   cégét, rendszámát, pozícióját a hívótól vette át.
--   Most:
--   • belső titok: a migráció véletlen titkot tesz a Vaultba
--     ('edge_internal_secret'); az adatbázis ezt küldi az x-internal-secret
--     fejlécben, a függvények a verify_internal_hook() RPC-vel ellenőrzik.
--     A titok soha nem hagyja el az adatbázist, kézzel senki nem kezeli.
--   • a riasztás csak a gumi azonosítóját és az okot küldi; a cég, a jármű,
--     a pozíció, az értékek és a címzettek az adatbázisból jönnek
--     (get_tire_alert_context – csak service role).
--   • címzettek: AKTÍV owner/admin, és AKTÍV manager – ha a managernek van
--     jármű-hozzárendelése, csak a saját járművei riasztását kapja (mint az
--     appban: can_see_vehicle_row).
-- FIX-72: a riasztás-push naplózása a notification_log-ba (kind='tire_alert')
--   az Edge Function-ből, címzettenként.
-- FIX-95: inaktív sofőrhöz nem rendelhető jármű (dv_insert_scope).
--
-- Sorrend élesben: ez a migráció, aztán AZONNAL a két Edge Function.
-- =============================================================

-- ── Belső titok (egyszer jön létre; ismételt futtatásnál marad) ──
DO $s$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'edge_internal_secret') THEN
    PERFORM vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'edge_internal_secret',
      'Belső hívások (trigger/cron → Edge Function) azonosítása – FIX-70');
  END IF;
END
$s$;

-- Az Edge Function ezzel ellenőrzi a fejlécet (a titkot nem adja ki)
CREATE OR REPLACE FUNCTION public.verify_internal_hook(p_secret text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $f$
  SELECT p_secret IS NOT NULL AND length(p_secret) >= 32 AND EXISTS (
    SELECT 1 FROM vault.decrypted_secrets
    WHERE name = 'edge_internal_secret' AND decrypted_secret = p_secret);
$f$;
REVOKE ALL ON FUNCTION public.verify_internal_hook(text) FROM anon, authenticated, public;
GRANT EXECUTE ON FUNCTION public.verify_internal_hook(text) TO service_role;

-- ── A riasztás adatai és címzettjei az adatbázisból ─────────────
CREATE OR REPLACE FUNCTION public.get_tire_alert_context(p_tire_id integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $f$
  SELECT jsonb_build_object(
    'tire_id', t.id,
    'company_id', v.company_id,
    'vehicle_id', v.id,
    'plate', v.plate_number,
    'vehicle_type', v.type::text,
    'position', t.position,
    'current_mm', t.current_mm,
    'current_bar', t.current_bar,
    'has_damage', t.has_damage,
    'recipients', COALESCE((
      SELECT jsonb_agg(p.id)
      FROM profiles p
      WHERE p.company_id = v.company_id
        AND p.status = 'active'
        AND (
          p.role IN ('owner', 'admin')
          OR (p.role = 'manager' AND (
                NOT EXISTS (SELECT 1 FROM driver_vehicles d WHERE d.profile_id = p.id)
                OR EXISTS (SELECT 1 FROM driver_vehicles d
                           WHERE d.profile_id = p.id AND d.vehicle_id = v.id)))
        )
    ), '[]'::jsonb)
  )
  FROM tires t
  JOIN vehicles v ON v.id = t.vehicle_id
  WHERE t.id = p_tire_id;
$f$;
REVOKE ALL ON FUNCTION public.get_tire_alert_context(integer) FROM anon, authenticated, public;
GRANT EXECUTE ON FUNCTION public.get_tire_alert_context(integer) TO service_role;

-- ── Trigger: csak gumi-azonosító + ok, belső titokkal ───────────
CREATE OR REPLACE FUNCTION public.notify_tire_threshold()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_type      text;
  v_crit_mm   numeric;
  v_crit_bar  numeric;
  v_was_ok    boolean;
  v_now_crit  boolean;
  v_new_dmg   boolean;
  v_url       text;
  v_key       text;
  v_secret    text;
  v_reason    text;
BEGIN
  IF NEW.vehicle_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT v.type::text INTO v_type FROM vehicles v WHERE v.id = NEW.vehicle_id;

  v_crit_mm  := CASE WHEN v_type = 'truck' THEN 4 WHEN v_type = 'car' THEN 1.6 ELSE 3 END;
  v_crit_bar := CASE WHEN v_type = 'car' THEN 1.8 ELSE 6.0 END;

  v_new_dmg := NEW.has_damage IS TRUE AND (TG_OP = 'INSERT' OR OLD.has_damage IS DISTINCT FROM TRUE);

  v_now_crit := (NEW.current_mm IS NOT NULL AND NEW.current_mm <= v_crit_mm)
             OR (NEW.current_bar IS NOT NULL AND NEW.current_bar <= v_crit_bar);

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
    RETURN NEW;
  END IF;

  SELECT decrypted_secret INTO v_url    FROM vault.decrypted_secrets WHERE name = 'edge_base_url';
  SELECT decrypted_secret INTO v_key    FROM vault.decrypted_secrets WHERE name = 'edge_anon_key';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'edge_internal_secret';
  IF v_url IS NULL OR v_key IS NULL OR v_secret IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url     := v_url || '/functions/v1/notify-tire-alert',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_key,
      'x-internal-secret', v_secret
    ),
    body    := jsonb_build_object('tire_id', NEW.id, 'reason', v_reason)
  );

  RETURN NEW;
END;
$function$;

-- ── Napi emlékeztető: ugyanaz a belső titok ─────────────────────
CREATE OR REPLACE FUNCTION public.notify_missing_uploads()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_list   jsonb;
  v_count  integer;
  v_url    text;
  v_key    text;
  v_secret text;
BEGIN
  v_list  := public.get_overdue_uploaders();
  v_count := jsonb_array_length(COALESCE(v_list, '[]'::jsonb));

  IF v_count = 0 THEN
    RETURN jsonb_build_object('recipients', 0, 'posted', false);
  END IF;

  SELECT decrypted_secret INTO v_url    FROM vault.decrypted_secrets WHERE name = 'edge_base_url';
  SELECT decrypted_secret INTO v_key    FROM vault.decrypted_secrets WHERE name = 'edge_anon_key';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'edge_internal_secret';
  IF v_url IS NULL OR v_key IS NULL OR v_secret IS NULL THEN
    RETURN jsonb_build_object('recipients', v_count, 'posted', false,
                              'error', 'Hiányzó Vault-konfiguráció (edge_base_url / edge_anon_key / edge_internal_secret)');
  END IF;

  PERFORM net.http_post(
    url     := v_url || '/functions/v1/notify-missing-upload',
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_key,
      'x-internal-secret', v_secret
    ),
    body    := jsonb_build_object('recipients', v_list)
  );

  RETURN jsonb_build_object('recipients', v_count, 'posted', true);
END;
$function$;

-- ── FIX-95: inaktív sofőrhöz nem rendelhető jármű ───────────────
DROP POLICY IF EXISTS dv_insert_scope ON public.driver_vehicles;
CREATE POLICY dv_insert_scope ON public.driver_vehicles
  FOR INSERT WITH CHECK (
    can_manage_vehicle(vehicle_id) AND EXISTS (
      SELECT 1 FROM profiles pr
      WHERE pr.id = driver_vehicles.profile_id
        AND pr.company_id = get_my_company_id()
        AND role_rank(pr.role) < my_rank()
        AND pr.status = 'active'
    )
  );
