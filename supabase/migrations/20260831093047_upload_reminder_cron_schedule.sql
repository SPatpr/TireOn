-- Migrációs-előzmény helyőrző (FIX-73, 2026-11-28)
--
-- Ez az éles adatbázisban külön bejegyzésként futott le, a tartalma viszont a
-- 20260831093039_upload_reminder_cron.sql fájlban van (ott egy fájlban szerepel a teljes lépés).
-- A fájl csak azért van, hogy a helyi és az éles migrációs előzmény egy az
-- egyben egyezzen; szándékosan nem futtat semmit.
SELECT 1;
