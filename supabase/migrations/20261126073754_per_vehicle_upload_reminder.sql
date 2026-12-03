-- =============================================================
-- EMLÉKEZTETŐ JÁRMŰVENKÉNT, sofőrönként naponta EGY összevont pushban (FIX-91)
--
-- Eddig: a sofőr bármelyik mérése az összes járművére újraindította a határidőt.
-- Most járművenként: határidő = a JÁRMŰ utolsó mérése (bárki végezte) +
-- inspection_interval_days (naptári nap, Europe/Budapest). Ha még nem mérték,
-- a jármű létrehozása a viszonyítási pont.
--   • előzetes: 7→1, 14→1, 30→3, 60→5, 90→5 nappal előtte, járművenként és
--     mérésenként egyszer (a napló meta.vehicle_ids mezőjéből tudjuk),
--   • a határidő napján, majd lejárat után naponta.
-- Kerék nélküli járműre nem szól (nincs mit mérni).
-- Egy sofőr egy sor; a fő mezők a legsürgősebb járműé, a vehicles tömb az összes.
--
-- Sorrend: előbb a notify-missing-upload Edge Function (az írja a vehicle_ids-t),
-- aztán ez. Csak ez az egy függvény változik.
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
  pair AS (
    SELECT DISTINCT p.id AS pid, p.company_id AS cid, p.full_name::text AS name,
           v.id AS vid, v.plate_number::text AS plate, v.created_at AS vehicle_created,
           cfg.interval_days,
           LEAST(5, GREATEST(1, round(cfg.interval_days * 0.1)))::int AS lead_days
    FROM profiles p
    JOIN cfg ON cfg.cid = p.company_id AND cfg.enabled
    JOIN driver_vehicles dv ON dv.profile_id = p.id
    JOIN vehicles v ON v.id = dv.vehicle_id AND v.company_id = p.company_id
    WHERE p.role = 'driver'
      AND COALESCE(p.status, 'active') = 'active'
      AND EXISTS (
        SELECT 1 FROM tires t
        WHERE t.vehicle_id = v.id AND t.status = 'mounted' AND t.position IS NOT NULL
      )
  ),
  last_up AS (
    SELECT i.vehicle_id AS vid, max(i.measured_at) AS last_at
    FROM inspections i
    WHERE i.vehicle_id IN (SELECT vid FROM pair)
    GROUP BY i.vehicle_id
  ),
  base AS (
    SELECT pair.*, l.last_at,
           -- a "timestamp without time zone" oszlopok UTC-ben tárolnak
           (COALESCE(l.last_at, pair.vehicle_created) AT TIME ZONE 'UTC') AS base_at
    FROM pair
    LEFT JOIN last_up l ON l.vid = pair.vid
  ),
  calc AS (
    SELECT base.*,
           (base_at AT TIME ZONE 'Europe/Budapest')::date + interval_days AS due_date,
           (base_at AT TIME ZONE 'Europe/Budapest')::date + interval_days
             - (now() AT TIME ZONE 'Europe/Budapest')::date AS days_left
    FROM base
    WHERE base_at IS NOT NULL
  ),
  hit AS (
    SELECT c.*,
           CASE WHEN c.days_left > 0 THEN 'soon'
                WHEN c.days_left = 0 THEN 'due'
                ELSE 'overdue' END AS stage,
           CASE WHEN c.last_at IS NULL THEN NULL
                ELSE floor(EXTRACT(EPOCH FROM (now() - c.base_at)) / 86400)::int
           END AS days_since_last,
           row_number() OVER (PARTITION BY c.pid ORDER BY c.days_left, c.plate, c.vid) AS rn
    FROM calc c
    WHERE c.days_left <= 0
       -- előtte egyszer (ha egy futás kimarad, a következő pótolja)
       OR (c.days_left <= c.lead_days AND NOT EXISTS (
             SELECT 1 FROM notification_log nl
             WHERE nl.profile_id = c.pid
               AND nl.kind = 'missing_upload'
               AND nl.sent_at > c.base_at
               AND nl.meta -> 'vehicle_ids' @> to_jsonb(c.vid)
           ))
  )
  SELECT COALESCE(jsonb_agg(row_to_json(x)), '[]'::jsonb)
  FROM (
    SELECT h.pid AS profile_id, h.cid AS company_id, h.name AS full_name,
           h.plate, h.last_at AS last_upload, h.days_since_last,
           h.interval_days, h.lead_days, h.due_date, h.days_left, h.stage,
           (SELECT jsonb_agg(jsonb_build_object(
                     'vehicle_id', o.vid, 'plate', o.plate, 'stage', o.stage,
                     'days_left', o.days_left, 'due_date', o.due_date,
                     'last_upload', o.last_at) ORDER BY o.rn)
            FROM hit o WHERE o.pid = h.pid) AS vehicles
    FROM hit h
    WHERE h.rn = 1
      -- 20 órán belül már kapott ilyet → nem küldünk újat
      AND NOT EXISTS (
        SELECT 1 FROM notification_log nl
        WHERE nl.profile_id = h.pid
          AND nl.kind = 'missing_upload'
          AND nl.sent_at > now() - interval '20 hours'
      )
  ) x;
$fn$;

REVOKE ALL ON FUNCTION public.get_overdue_uploaders() FROM anon, authenticated, public;
