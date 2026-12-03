-- =============================================================
-- EMLÉKEZTETŐ a cég ELLENŐRZÉSI GYAKORISÁGÁHOZ igazítva (FIX-90)
--
-- Eddig: külön türelmi idő (upload_reminder_days) után naponta ment a push,
-- a cég elvárt gyakoriságától (inspection_interval_days) függetlenül.
-- Most a határidő = utolsó mérés + gyakoriság (naptári nap, Europe/Budapest):
--   • 1. emlékeztető: a határidő ELŐTT – a gyakoriság 10%-a, 1 és 5 nap közt
--     (7→1, 14→1, 30→3, 60→5, 90→5 nap), mérésenként egyszer,
--   • a határidő napján,
--   • lejárat után naponta, amíg mérés nem érkezik.
-- Aki még sosem mért, annál a profil létrehozása a viszonyítási pont.
--
-- Az app párja: apps/mobile/src/lib/inspectionDue.js (reminderLeadDays).
-- Az upload_reminder_days oszlop megmarad, de már semmi nem használja.
-- Csak ez az egy függvény változik; az ütemezés és a jogosultság nem.
-- =============================================================

CREATE OR REPLACE FUNCTION public.get_overdue_uploaders()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
  WITH cfg AS (
    SELECT c.id AS cid,
           COALESCE(s.upload_reminder_enabled, true) AS enabled,
           COALESCE(s.inspection_interval_days, 30)::int AS interval_days
    FROM companies c
    LEFT JOIN company_settings s ON s.company_id = c.id
  ),
  drv AS (
    SELECT p.id AS pid, p.company_id AS cid, p.full_name::text AS name,
           p.created_at, cfg.interval_days,
           LEAST(5, GREATEST(1, round(cfg.interval_days * 0.1)))::int AS lead_days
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
  ),
  due AS (
    SELECT d.*, l.last_at,
           -- a "timestamp without time zone" oszlopok UTC-ben tárolnak
           (COALESCE(l.last_at, d.created_at) AT TIME ZONE 'UTC') AS base_at
    FROM drv d
    LEFT JOIN last_up l ON l.pid = d.pid
  ),
  calc AS (
    SELECT due.*,
           (base_at AT TIME ZONE 'Europe/Budapest')::date + interval_days AS due_date,
           (base_at AT TIME ZONE 'Europe/Budapest')::date + interval_days
             - (now() AT TIME ZONE 'Europe/Budapest')::date AS days_left
    FROM due
    WHERE base_at IS NOT NULL
  )
  SELECT COALESCE(jsonb_agg(row_to_json(x)), '[]'::jsonb)
  FROM (
    SELECT c.pid AS profile_id, c.cid AS company_id, c.name AS full_name,
           veh.plate,
           c.last_at AS last_upload,
           CASE WHEN c.last_at IS NULL THEN NULL
                ELSE floor(EXTRACT(EPOCH FROM (now() - c.base_at)) / 86400)::int
           END AS days_since_last,
           c.interval_days, c.lead_days, c.due_date, c.days_left,
           CASE WHEN c.days_left > 0 THEN 'soon'
                WHEN c.days_left = 0 THEN 'due'
                ELSE 'overdue' END AS stage
    FROM calc c
    LEFT JOIN veh ON veh.pid = c.pid
    WHERE (
        -- a határidő napján és lejárat után naponta
        c.days_left <= 0
        -- előtte egyszer (ha egy futás kimarad, a következő pótolja)
        OR (c.days_left <= c.lead_days AND NOT EXISTS (
              SELECT 1 FROM notification_log nl
              WHERE nl.profile_id = c.pid
                AND nl.kind = 'missing_upload'
                AND nl.sent_at > c.base_at
            ))
      )
      -- 20 órán belül már kapott ilyet → nem küldünk újat
      AND NOT EXISTS (
        SELECT 1 FROM notification_log nl
        WHERE nl.profile_id = c.pid
          AND nl.kind = 'missing_upload'
          AND nl.sent_at > now() - interval '20 hours'
      )
  ) x;
$fn$;

REVOKE ALL ON FUNCTION public.get_overdue_uploaders() FROM anon, authenticated, public;

COMMENT ON COLUMN public.company_settings.upload_reminder_days IS
  'ELAVULT (2026-11-26): az emlékeztető az inspection_interval_days-hez igazodik.';
