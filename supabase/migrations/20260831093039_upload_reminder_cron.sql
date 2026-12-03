-- =============================================================
-- ELMARADT ADATFELTÖLTÉS – emlékeztető push a SOFŐRÖKNEK (ütemezett)
--
-- Tématerv-pont: "Push értesítés küldése elmaradt adatok feltöltéséről,
-- sofőröknek". A meglévő push-lánc (push_tokens + Expo) már állt, csak
-- ütemező hiányzott hozzá – ezt pótolja a pg_cron.
--
-- Lánc:
--   pg_cron (naponta 16:00 UTC)
--     → public.notify_missing_uploads()      – kit kell figyelmeztetni?
--       → net.http_post (pg_net, Vault-titkokkal)
--         → notify-missing-upload Edge Function – Expo push + naplózás
--           → public.notification_log          – mi ment ki, kinek, mikor
--
-- Kit értesítünk? Olyan AKTÍV sofőrt, aki
--   • olyan céghez tartozik, ahol az emlékeztető be van kapcsolva,
--   • van hozzárendelt járműve (jármű nélkül nincs mit mérnie),
--   • és a türelmi időnél (upload_reminder_days) régebben töltött fel.
-- Aki még SOHA nem töltött fel, annál a profil létrehozása a viszonyítási
-- pont – így az aznap felvett sofőrt nem nyaggatjuk azonnal.
--
-- Duplikáció ellen: a notification_log 20 órás ablaka. A napi futás így
-- akkor sem küld kétszer, ha a job manuálisan is elindul.
-- =============================================================

-- ─────────────────────────────────────────────────────────────
-- 1) ÜTEMEZŐ
-- ─────────────────────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- ─────────────────────────────────────────────────────────────
-- 2) CÉG-SZINTŰ BEÁLLÍTÁS (tulajdonos kapcsolja a mobilappban)
-- ─────────────────────────────────────────────────────────────
ALTER TABLE public.company_settings
  ADD COLUMN IF NOT EXISTS upload_reminder_enabled boolean  NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS upload_reminder_days    smallint NOT NULL DEFAULT 1;

DO $do$
BEGIN
  ALTER TABLE public.company_settings
    ADD CONSTRAINT company_settings_reminder_days_chk
    CHECK (upload_reminder_days BETWEEN 1 AND 30);
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$do$;

-- ─────────────────────────────────────────────────────────────
-- 3) ÉRTESÍTÉS-NAPLÓ
-- Nem csak duplikáció-védelem: ez lesz az ütemezett jelentések
-- ("milyen értesítések mentek ki") adatforrása is.
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.notification_log (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id integer REFERENCES public.companies(id) ON DELETE CASCADE,
  profile_id uuid    REFERENCES public.profiles(id)  ON DELETE CASCADE,
  kind       text    NOT NULL,                    -- 'missing_upload' | 'tire_alert' | ...
  channel    text    NOT NULL DEFAULT 'push',
  sent_at    timestamptz NOT NULL DEFAULT now(),
  meta       jsonb
);

CREATE INDEX IF NOT EXISTS idx_notification_log_profile_kind
  ON public.notification_log(profile_id, kind, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_notification_log_company
  ON public.notification_log(company_id, sent_at DESC);

ALTER TABLE public.notification_log ENABLE ROW LEVEL SECURITY;

-- Olvasás: a saját cég vezetése. ÍRÁS-policy SZÁNDÉKOSAN NINCS – a naplót
-- kizárólag az Edge Function írja service_role kulccsal (RLS-t megkerülve),
-- így a kliens nem tud hamis "kiküldve" bejegyzést gyártani.
DROP POLICY IF EXISTS "notification_log_select_management" ON public.notification_log;
CREATE POLICY "notification_log_select_management" ON public.notification_log
FOR SELECT TO authenticated
USING (
  company_id = public.current_company_id()
  AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role = ANY (ARRAY['owner'::user_role, 'admin'::user_role, 'manager'::user_role])
  )
);

-- ─────────────────────────────────────────────────────────────
-- 4) KIT KELL FIGYELMEZTETNI?
-- Külön függvény, hogy a lista SZÁRAZON is lekérdezhető legyen
-- (tesztelés, jelentés) anélkül, hogy push menne ki.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_overdue_uploaders()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
  WITH cfg AS (
    SELECT c.id AS cid,
           COALESCE(s.upload_reminder_enabled, true)     AS enabled,
           COALESCE(s.upload_reminder_days, 1)::smallint AS grace_days
    FROM companies c
    LEFT JOIN company_settings s ON s.company_id = c.id
  ),
  drv AS (
    SELECT p.id AS pid, p.company_id AS cid, p.full_name::text AS name,
           p.created_at, cfg.grace_days
    FROM profiles p
    JOIN cfg ON cfg.cid = p.company_id AND cfg.enabled
    WHERE p.role = 'driver'
      AND COALESCE(p.status, 'active') = 'active'
      -- jármű nélküli sofőrnek nincs mit mérnie
      AND EXISTS (
        SELECT 1 FROM driver_vehicles dv
        JOIN vehicles v ON v.id = dv.vehicle_id
        WHERE dv.profile_id = p.id AND v.company_id = p.company_id
      )
  ),
  last_up AS (
    SELECT i.user_id AS pid, max(i.measured_at) AS last_at
    FROM inspections i
    WHERE i.user_id IS NOT NULL
    GROUP BY i.user_id
  ),
  veh AS (
    SELECT DISTINCT ON (dv.profile_id) dv.profile_id AS pid, ve.plate_number::text AS plate
    FROM driver_vehicles dv
    JOIN vehicles ve ON ve.id = dv.vehicle_id
    ORDER BY dv.profile_id, dv.created_at DESC
  )
  SELECT COALESCE(jsonb_agg(row_to_json(x)), '[]'::jsonb)
  FROM (
    SELECT d.pid AS profile_id, d.cid AS company_id, d.name AS full_name,
           veh.plate,
           l.last_at AS last_upload,
           CASE WHEN l.last_at IS NULL THEN NULL
                ELSE floor(EXTRACT(EPOCH FROM (now()::timestamp - l.last_at)) / 86400)::int
           END AS days_since_last,
           d.grace_days
    FROM drv d
    LEFT JOIN last_up l ON l.pid = d.pid
    LEFT JOIN veh     ON veh.pid = d.pid
    WHERE COALESCE(l.last_at, d.created_at)
            < now()::timestamp - (d.grace_days || ' days')::interval
      -- 20 órán belül már kapott ilyet → nem küldünk újat
      AND NOT EXISTS (
        SELECT 1 FROM notification_log nl
        WHERE nl.profile_id = d.pid
          AND nl.kind = 'missing_upload'
          AND nl.sent_at > now() - interval '20 hours'
      )
  ) x;
$fn$;

-- ─────────────────────────────────────────────────────────────
-- 5) AZ ÜTEMEZETT MUNKA
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.notify_missing_uploads()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_list  jsonb;
  v_count integer;
  v_url   text;
  v_key   text;
BEGIN
  v_list  := public.get_overdue_uploaders();
  v_count := jsonb_array_length(COALESCE(v_list, '[]'::jsonb));

  IF v_count = 0 THEN
    RETURN jsonb_build_object('recipients', 0, 'posted', false);
  END IF;

  -- Vault-konfiguráció (a kulcs sosem kerül kódba)
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'edge_base_url';
  SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'edge_anon_key';
  IF v_url IS NULL OR v_key IS NULL THEN
    RETURN jsonb_build_object('recipients', v_count, 'posted', false,
                              'error', 'Hiányzó Vault-konfiguráció (edge_base_url / edge_anon_key)');
  END IF;

  PERFORM net.http_post(
    url     := v_url || '/functions/v1/notify-missing-upload',
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_key
    ),
    body    := jsonb_build_object('recipients', v_list)
  );

  RETURN jsonb_build_object('recipients', v_count, 'posted', true);
END;
$fn$;

-- Ezeket kizárólag az ütemező (postgres) hívja – a kliens felől nem elérhetők.
REVOKE ALL ON FUNCTION public.get_overdue_uploaders()  FROM anon, authenticated, public;
REVOKE ALL ON FUNCTION public.notify_missing_uploads() FROM anon, authenticated, public;

-- ─────────────────────────────────────────────────────────────
-- 6) ÜTEMEZÉS – minden nap 16:00 UTC (nyári időszámításban 18:00 helyi idő)
-- Az adatbázis időzónája UTC, a pg_cron is UTC szerint ütemez.
-- ─────────────────────────────────────────────────────────────
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'notify-missing-uploads';

SELECT cron.schedule(
  'notify-missing-uploads',
  '0 16 * * *',
  $job$SELECT public.notify_missing_uploads();$job$
);
