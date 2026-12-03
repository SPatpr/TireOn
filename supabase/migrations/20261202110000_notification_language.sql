-- =============================================================
-- Értesítések nyelve (FIX-67 folytatása: angol e-mailek és push-ok)
--
-- push_tokens.language       – az eszközön beállított app-nyelv; a push
--                               ezen a nyelven megy (a push is eszközre megy)
-- report_schedules.language  – az ütemezett jelentés-levél nyelve: annak a
--                               nyelve, aki az ütemezést utoljára mentette
--
-- Mindkettő 'hu' alapértelmezésű → a meglévő sorok és a régi app-verziók
-- változatlanul magyarul kapják az üzeneteket. Csak oszlop-hozzáadás: a
-- meglévő RLS-szabályok (push_tokens_own, report_schedules policyk) ezt is
-- lefedik, új jogosultság nem kell.
-- =============================================================

ALTER TABLE public.push_tokens
  ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'hu';

ALTER TABLE public.report_schedules
  ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'hu';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'push_tokens_language_chk') THEN
    ALTER TABLE public.push_tokens
      ADD CONSTRAINT push_tokens_language_chk CHECK (language IN ('hu', 'en'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_schedules_language_chk') THEN
    ALTER TABLE public.report_schedules
      ADD CONSTRAINT report_schedules_language_chk CHECK (language IN ('hu', 'en'));
  END IF;
END $$;

COMMENT ON COLUMN public.push_tokens.language IS 'Az eszközön beállított app-nyelv (hu/en) – a push-értesítés nyelve';
COMMENT ON COLUMN public.report_schedules.language IS 'Az ütemezett jelentés-levél nyelve (hu/en) – az utolsó mentő nyelve';
