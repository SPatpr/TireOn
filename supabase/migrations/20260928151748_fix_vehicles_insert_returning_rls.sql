-- =============================================================
-- JAVÍTÁS: járműfelvétel "new row violates row-level security policy"
--
-- Alkalmazva: 2026-09-28 (Supabase MCP, migration: fix_vehicles_insert_returning_rls)
--
-- HIBA: a 20260903082031_role_layers.sql óta a tulajdonos sem tudott járművet
-- felvenni. A sima INSERT átment, de az INSERT ... RETURNING (amit a
-- supabase-js .insert().select() küld) elbukott.
--
-- OK: a Postgres a VISSZAOLVASOTT sorra is lefuttatja a SELECT szabályt.
-- A vehicles_select_scope a can_see_vehicle(id) függvényt hívta, ami KÜLÖN
-- LEKÉRDEZÉSSEL kereste vissza a sort az id alapján – ám a függvény
-- lekérdezése az utasítás elején rögzített pillanatképet látja, amiben az
-- épp beszúrt sor még nincs benne. → "nem látható" → RLS-sértés.
--
-- JAVÍTÁS: a vehicles tábla SAJÁT szabályai a sor oszlopaiból (id,
-- company_id) döntenek, tábla-lekérdezés nélkül (can_*_vehicle_row).
-- A régi, id alapú függvények megmaradnak a többi táblához (tires,
-- inspections): ott a jármű már létezik, a visszakeresés helyes. Most már
-- a sor-alapú változatra delegálnak, így a logika EGY helyen él.
--
-- TANULSÁG: egy tábla RLS-szabálya soha ne keresse vissza SAJÁT magát
-- id alapján – beszúráskor az új sor még nem látható a saját lekérdezésnek.
--
-- Ellenőrizve (authenticated szerepben, visszagörgetett tranzakcióban):
--   owner  INSERT ... RETURNING → sikeres
--   driver SELECT               → továbbra is csak a saját 2 járműve
-- =============================================================

CREATE OR REPLACE FUNCTION public.can_see_vehicle_row(p_vehicle_id integer, p_company_id integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT p_company_id = public.current_company_id()
     AND (
       public.my_rank() >= 3
       OR (public.my_rank() = 2 AND (NOT public.has_vehicle_scope()
            OR EXISTS (SELECT 1 FROM driver_vehicles dv
                       WHERE dv.profile_id = (SELECT auth.uid()) AND dv.vehicle_id = p_vehicle_id)))
       OR (public.my_rank() = 1 AND EXISTS (SELECT 1 FROM driver_vehicles dv
                       WHERE dv.profile_id = (SELECT auth.uid()) AND dv.vehicle_id = p_vehicle_id))
     );
$fn$;

CREATE OR REPLACE FUNCTION public.can_manage_vehicle_row(p_vehicle_id integer, p_company_id integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT p_company_id = public.current_company_id()
     AND (
       public.my_rank() >= 3
       OR (public.my_rank() = 2 AND (NOT public.has_vehicle_scope()
            OR EXISTS (SELECT 1 FROM driver_vehicles dv
                       WHERE dv.profile_id = (SELECT auth.uid()) AND dv.vehicle_id = p_vehicle_id)))
     );
$fn$;

CREATE OR REPLACE FUNCTION public.can_see_vehicle(p_vehicle_id integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT COALESCE(
    (SELECT public.can_see_vehicle_row(v.id, v.company_id) FROM vehicles v WHERE v.id = p_vehicle_id),
    false);
$fn$;

CREATE OR REPLACE FUNCTION public.can_manage_vehicle(p_vehicle_id integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT COALESCE(
    (SELECT public.can_manage_vehicle_row(v.id, v.company_id) FROM vehicles v WHERE v.id = p_vehicle_id),
    false);
$fn$;

GRANT EXECUTE ON FUNCTION public.can_see_vehicle_row(integer, integer)    TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_vehicle_row(integer, integer) TO authenticated;

DROP POLICY IF EXISTS "vehicles_select_scope" ON public.vehicles;
CREATE POLICY "vehicles_select_scope" ON public.vehicles
FOR SELECT TO authenticated
USING (public.can_see_vehicle_row(id, company_id));

DROP POLICY IF EXISTS "vehicles_update_scope" ON public.vehicles;
CREATE POLICY "vehicles_update_scope" ON public.vehicles
FOR UPDATE TO authenticated
USING (public.can_manage_vehicle_row(id, company_id))
WITH CHECK (company_id = public.current_company_id());
