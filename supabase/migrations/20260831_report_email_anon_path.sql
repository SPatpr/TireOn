-- =============================================================
-- AZ ÜTEMEZETT JELENTÉS-E-MAIL NEM IGÉNYEL SERVICE KULCSOT
--
-- Alkalmazva: 2026-08-31 (Supabase MCP, migration: scheduled_report_email_anon_path)
--
-- ELŐZMÉNY: a run_scheduled_reports() eredetileg egy 'edge_service_key'
-- nevű Vault-titkot várt, hogy service_role jogosultsággal hívja meg a
-- send-report-email Edge Functiont. Ez azt jelentette volna, hogy a
-- projekt legerősebb kulcsát még egy helyre le kell másolni – fölöslegesen.
--
-- MEGOLDÁS: a cron a MÁR MEGLÉVŐ anon kulccsal hív (ugyanúgy, ahogy a
-- notify-missing-upload esetében). A visszaélést nem a kulcs titkossága
-- akadályozza meg, hanem maga az Edge Function logikája: anon hívásnál
--   • a címzettek KIZÁRÓLAG a report_schedules-ből jönnek (a kérés
--     törzsében megadott címzettlistát figyelmen kívül hagyja),
--   • csak 'scheduled' forrású jelentés küldhető,
--   • és csak akkor, ha még nem ment ki (emailed_at IS NULL) → egyszeri.
--
-- Így a legrosszabb eset is az, hogy egy amúgy is kimenő jelentés pár
-- perccel korábban érkezik meg a cég SAJÁT címzettjeihez – adatszivárgás
-- vagy ismételt kiküldés nem lehetséges.
--
-- A service kulcs továbbra is elsőbbséget élvez, ha valaki később mégis
-- felveszi a Vaultba 'edge_service_key' néven.
-- =============================================================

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

    -- E-mail csak akkor, ha van címzett. Címzett nélkül a jelentés akkor is
    -- elkészül és látszik az appban.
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
