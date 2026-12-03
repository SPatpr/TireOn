-- =============================================================
-- JELENTÉS-IDŐSZAK MAGYAR ÉJFÉLTŐL MAGYAR ÉJFÉLIG (FIX-85) – user döntése 2026-11-28
--
-- Eddig a napi/heti/havi időszak UTC éjféltől UTC éjfélig tartott (magyar
-- idő szerint hajnali 1-től/2-től), így egy éjjel 0:30-kor rögzített mérés az
-- előző napra/hétre került. Mostantól a határ budapesti éjfél, összhangban az
-- adatfeltöltési fegyelem budapesti naptári napjaival (FIX-51).
--
-- A period_to továbbra is KIZÁRÓ határ (a következő időszak első pillanata);
-- az app és a levél a záró napot period_to − 1 nappal írja ki.
-- A run-scheduled-reports cron 05:00 UTC-kor fut – ez mindkét időzónában
-- ugyanaz a naptári nap, így a hétfő/hó 1. feltétel változatlanul jó.
-- Régi jelentések: változatlanok (UTC határral); a kiírásuk ugyanúgy helyes.
-- =============================================================

CREATE OR REPLACE FUNCTION public.report_period(p_cadence text, p_now timestamptz DEFAULT now())
RETURNS TABLE (period_from timestamptz, period_to timestamptz)
LANGUAGE sql
STABLE
AS $fn$
  WITH l AS (SELECT p_now AT TIME ZONE 'Europe/Budapest' AS t)   -- budapesti helyi idő
  SELECT
    (CASE p_cadence
       WHEN 'daily'   THEN date_trunc('day',   l.t) - interval '1 day'
       WHEN 'weekly'  THEN date_trunc('week',  l.t) - interval '1 week'
       ELSE                date_trunc('month', l.t) - interval '1 month'
     END) AT TIME ZONE 'Europe/Budapest',
    (CASE p_cadence
       WHEN 'daily'   THEN date_trunc('day',   l.t)
       WHEN 'weekly'  THEN date_trunc('week',  l.t)
       ELSE                date_trunc('month', l.t)
     END) AT TIME ZONE 'Europe/Budapest'
  FROM l;
$fn$;
