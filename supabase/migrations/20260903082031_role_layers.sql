-- =============================================================
-- SZEREPKÖR-RÉTEGEK – a négy szint éles szétválasztása
--
-- Alkalmazva: 2026-09-03, három MCP-migrációként:
--   role_layers_foundation · role_layers_scope_helpers · role_layers_policies
--
-- A SZINTEK (hierarchikusak: minden szint tartalmazza az alatta lévőt)
--   owner   (4) – a CÉG gazdája: előfizetés, jogosultsági mátrix,
--                 jelentés-ütemezés, tulajdonos-átadás. Cégenként EGY.
--                 Az admin operatív jogait is megkapja – enélkül a frissen
--                 regisztrált cégalapító semmit nem tudna csinálni.
--   admin   (3) – teljes OPERATÍV jog: flotta, személyzet, raktár.
--                 A cég-szintű beállításokhoz nem nyúl.
--   manager (2) – TELEPHELY szint: a hozzá rendelt járművek és sofőrjeik.
--                 Járművet nem hoz létre és nem töröl, vezetőt nem vesz fel.
--   driver  (1) – kizárólag a SAJÁT járműve, kizárólag mérésrögzítés.
--
-- HÁROM HIBÁT IS JAVÍT, amelyek a bevezetés előtt derültek ki:
--   1) A regisztráló 'admin' lett, miközben a cég-beállítások 'owner'-t
--      követelnek → egy új cégben ezek a felületek ELÉRHETETLENEK voltak.
--   2) A prevent_profile_priv_escalation trigger nem hasonlított rangot,
--      így egy manager a saját profilját 'owner'-re írhatta át.
--   3) A vehicles/tires/inspections olvasás cégszintű volt, tehát a sofőr
--      a kollégái járműveit és méréseit is látta.
-- =============================================================


-- ═════════════════════════════════════════════════════════════
-- I. ALAPOK
-- ═════════════════════════════════════════════════════════════

-- A rang EGYETLEN igazságforrása (kliensoldali párja: lib/permissions.js)
CREATE OR REPLACE FUNCTION public.role_rank(r public.user_role)
RETURNS integer LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE r
           WHEN 'owner' THEN 4 WHEN 'admin' THEN 3
           WHEN 'manager' THEN 2 WHEN 'driver' THEN 1 ELSE 0
         END;
$fn$;

CREATE OR REPLACE FUNCTION public.my_rank()
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT COALESCE(
    (SELECT public.role_rank(role) FROM profiles WHERE id = (SELECT auth.uid())), 0);
$fn$;

GRANT EXECUTE ON FUNCTION public.role_rank(public.user_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_rank() TO authenticated;

-- Minden cégnek legyen tulajdonosa (a legmagasabb rangú, ennek híján a
-- legrégebbi tag lép elő)
WITH missing AS (
  SELECT c.id AS company_id FROM companies c
  WHERE NOT EXISTS (SELECT 1 FROM profiles p WHERE p.company_id = c.id AND p.role = 'owner')
),
pick AS (
  SELECT DISTINCT ON (p.company_id) p.id, p.company_id
  FROM profiles p JOIN missing m ON m.company_id = p.company_id
  ORDER BY p.company_id, public.role_rank(p.role) DESC, p.created_at ASC
)
UPDATE profiles p SET role = 'owner' FROM pick WHERE p.id = pick.id;

-- Cégenként PONTOSAN egy tulajdonos, adatbázis-szinten kikényszerítve
CREATE UNIQUE INDEX IF NOT EXISTS uniq_company_owner
  ON public.profiles (company_id) WHERE role = 'owner';

-- Jogosultság-emelés lezárása: csak NÁLAD SZIGORÚAN ALACSONYABB rangot
-- adhatsz, és csak nálad alacsonyabb rangú embernek. Sajátot soha.
CREATE OR REPLACE FUNCTION public.prevent_profile_priv_escalation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_actor uuid := auth.uid();
  v_actor_rank integer;
  v_actor_comp integer;
BEGIN
  IF v_actor IS NULL THEN RETURN NEW; END IF;  -- szerver-oldali művelet

  IF NEW.role IS NOT DISTINCT FROM OLD.role
     AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id THEN
    RETURN NEW;
  END IF;

  IF OLD.company_id IS NULL THEN RETURN NEW; END IF;  -- regisztráció

  -- A tulajdonos-átadás dedikált úton történik (az állítja be ezt a jelzőt)
  IF current_setting('app.allow_owner_transfer', true) = 'on' THEN RETURN NEW; END IF;

  SELECT company_id, public.role_rank(role) INTO v_actor_comp, v_actor_rank
  FROM profiles WHERE id = v_actor;

  IF v_actor_comp IS NULL OR v_actor_comp <> OLD.company_id THEN
    RAISE EXCEPTION 'Csak a saját céged tagjainak szerepkörét módosíthatod!';
  END IF;
  IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    RAISE EXCEPTION 'A cég módosítása nem engedélyezett!';
  END IF;
  IF NEW.id = v_actor THEN
    RAISE EXCEPTION 'A saját szerepkörödet nem módosíthatod!';
  END IF;
  IF public.role_rank(OLD.role) >= v_actor_rank THEN
    RAISE EXCEPTION 'Nem módosíthatod a veled azonos vagy magasabb szintű munkatárs szerepkörét!';
  END IF;
  IF public.role_rank(NEW.role) >= v_actor_rank THEN
    RAISE EXCEPTION 'Nem adhatsz a sajátoddal azonos vagy magasabb szerepkört!';
  END IF;

  RETURN NEW;
END;
$fn$;

-- Tulajdonos-átadás: egy tranzakcióban a régi owner admin lesz, az új owner
CREATE OR REPLACE FUNCTION public.transfer_ownership(p_new_owner uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_actor uuid := auth.uid(); v_comp integer;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Nem vagy bejelentkezve!'; END IF;

  SELECT company_id INTO v_comp FROM profiles WHERE id = v_actor AND role = 'owner';
  IF v_comp IS NULL THEN
    RAISE EXCEPTION 'Csak a jelenlegi tulajdonos adhatja át a tulajdonjogot!';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = p_new_owner AND company_id = v_comp) THEN
    RAISE EXCEPTION 'Az új tulajdonos nem a céged tagja!';
  END IF;
  IF p_new_owner = v_actor THEN RAISE EXCEPTION 'Már te vagy a tulajdonos.'; END IF;

  PERFORM set_config('app.allow_owner_transfer', 'on', true);  -- csak e tranzakcióra
  UPDATE profiles SET role = 'admin' WHERE id = v_actor;
  UPDATE profiles SET role = 'owner' WHERE id = p_new_owner;
  PERFORM set_config('app.allow_owner_transfer', 'off', true);
END;
$fn$;

REVOKE ALL ON FUNCTION public.transfer_ownership(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.transfer_ownership(uuid) TO authenticated;


-- ═════════════════════════════════════════════════════════════
-- II. HATÓKÖR
--
-- A "telephely" itt NEM külön entitás, hanem a munkatárshoz RENDELT
-- JÁRMŰVEK halmaza (driver_vehicles) – ez a kapcsolótábla már létezett, és
-- a meglévő hozzárendelő felület bármely profilra működik. Ha a telephely
-- később önálló fogalommá válik (több telephely, cím, vezető), egy sites
-- tábla + vehicles.site_id a folytatás; akkor is CSAK ez a három függvény
-- módosul, a policy-k nem.
--
-- VISSZAFELÉ KOMPATIBILIS: akinek nincs hozzárendelése, ott a szűkítés nem
-- lép életbe – így a bevezetés senkit nem zárt ki a meglévő adatokból.
-- ═════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.has_vehicle_scope()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT EXISTS (SELECT 1 FROM driver_vehicles WHERE profile_id = (SELECT auth.uid()));
$fn$;

CREATE OR REPLACE FUNCTION public.can_see_vehicle(p_vehicle_id integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM vehicles v
    WHERE v.id = p_vehicle_id AND v.company_id = public.current_company_id()
      AND (
        public.my_rank() >= 3
        OR (public.my_rank() = 2 AND (NOT public.has_vehicle_scope()
             OR EXISTS (SELECT 1 FROM driver_vehicles dv
                        WHERE dv.profile_id = (SELECT auth.uid()) AND dv.vehicle_id = v.id)))
        OR (public.my_rank() = 1 AND EXISTS (SELECT 1 FROM driver_vehicles dv
                        WHERE dv.profile_id = (SELECT auth.uid()) AND dv.vehicle_id = v.id))
      )
  );
$fn$;

CREATE OR REPLACE FUNCTION public.can_manage_vehicle(p_vehicle_id integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM vehicles v
    WHERE v.id = p_vehicle_id AND v.company_id = public.current_company_id()
      AND (
        public.my_rank() >= 3
        OR (public.my_rank() = 2 AND (NOT public.has_vehicle_scope()
             OR EXISTS (SELECT 1 FROM driver_vehicles dv
                        WHERE dv.profile_id = (SELECT auth.uid()) AND dv.vehicle_id = v.id)))
      )
  );
$fn$;

CREATE OR REPLACE FUNCTION public.can_view_warehouse()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT public.my_rank() >= 2
      OR COALESCE((SELECT s.drivers_can_view_warehouse FROM company_settings s
                   WHERE s.company_id = public.current_company_id()), false);
$fn$;

GRANT EXECUTE ON FUNCTION public.has_vehicle_scope()         TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_see_vehicle(integer)    TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_vehicle(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_warehouse()        TO authenticated;


-- ═════════════════════════════════════════════════════════════
-- III. A SZINTEK KIKÉNYSZERÍTÉSE AZ RLS-BEN
-- ═════════════════════════════════════════════════════════════

-- ── JÁRMŰVEK ────────────────────────────────────────────────
DROP POLICY IF EXISTS "Cégtagok láthatják a járműveket" ON public.vehicles;
CREATE POLICY "vehicles_select_scope" ON public.vehicles
FOR SELECT TO authenticated USING (public.can_see_vehicle(id));

-- Jármű felvétele/törlése a flotta egészét érinti → admin/owner
DROP POLICY IF EXISTS "Admins can insert vehicles" ON public.vehicles;
CREATE POLICY "vehicles_insert_admin" ON public.vehicles
FOR INSERT TO authenticated
WITH CHECK (company_id = public.current_company_id() AND public.my_rank() >= 3);

DROP POLICY IF EXISTS "Adminok törölhetnek járművet" ON public.vehicles;
CREATE POLICY "vehicles_delete_admin" ON public.vehicles
FOR DELETE TO authenticated
USING (company_id = public.current_company_id() AND public.my_rank() >= 3);

-- Meglévő jármű szerkesztése: a manager a hozzá rendelteket is
DROP POLICY IF EXISTS "Adminok és managerek frissíthetik a járművet" ON public.vehicles;
CREATE POLICY "vehicles_update_scope" ON public.vehicles
FOR UPDATE TO authenticated
USING (public.can_manage_vehicle(id))
WITH CHECK (company_id = public.current_company_id());

-- ── PROFILOK – csak nálad ALACSONYABB rangú munkatárs ───────
DROP POLICY IF EXISTS "Admin és Menedzser csak a saját cégét szerkesztheti" ON public.profiles;
CREATE POLICY "profiles_update_lower_rank" ON public.profiles
FOR UPDATE TO authenticated
USING (company_id = public.get_my_company_id() AND public.my_rank() >= 2
       AND public.role_rank(role) < public.my_rank())
WITH CHECK (company_id = public.get_my_company_id());

DROP POLICY IF EXISTS "profiles_delete_management" ON public.profiles;
CREATE POLICY "profiles_delete_lower_rank" ON public.profiles
FOR DELETE TO authenticated
USING (company_id = public.get_my_company_id() AND public.my_rank() >= 2
       AND public.role_rank(role) < public.my_rank()
       AND id <> (SELECT auth.uid()));

-- ── SOFŐR–JÁRMŰ HOZZÁRENDELÉS ───────────────────────────────
DROP POLICY IF EXISTS "dv_insert_management" ON public.driver_vehicles;
CREATE POLICY "dv_insert_scope" ON public.driver_vehicles
FOR INSERT TO authenticated
WITH CHECK (
  public.can_manage_vehicle(vehicle_id)
  AND EXISTS (SELECT 1 FROM public.profiles pr
              WHERE pr.id = driver_vehicles.profile_id
                AND pr.company_id = public.get_my_company_id()
                AND public.role_rank(pr.role) < public.my_rank())
);

DROP POLICY IF EXISTS "dv_delete_management" ON public.driver_vehicles;
CREATE POLICY "dv_delete_scope" ON public.driver_vehicles
FOR DELETE TO authenticated USING (public.can_manage_vehicle(vehicle_id));

-- ── ABRONCSOK – a felszerelt gumi a jármű láthatóságát követi ─
DROP POLICY IF EXISTS "Cégtagok láthatják a gumikat" ON public.tires;
CREATE POLICY "tires_select_scope" ON public.tires
FOR SELECT TO authenticated
USING (company_id = public.current_company_id()
       AND (CASE WHEN vehicle_id IS NULL THEN public.can_view_warehouse()
                 ELSE public.can_see_vehicle(vehicle_id) END));

DROP POLICY IF EXISTS "Adminok és managerek adhatnak hozzá gumikat" ON public.tires;
CREATE POLICY "tires_insert_scope" ON public.tires
FOR INSERT TO authenticated
WITH CHECK (company_id = public.current_company_id()
            AND (CASE WHEN vehicle_id IS NULL THEN public.my_rank() >= 2
                      ELSE public.can_manage_vehicle(vehicle_id) END));

DROP POLICY IF EXISTS "Adminok és managerek frissíthetik a gumikat" ON public.tires;
CREATE POLICY "tires_update_scope" ON public.tires
FOR UPDATE TO authenticated
USING (company_id = public.current_company_id()
       AND (CASE WHEN vehicle_id IS NULL THEN public.my_rank() >= 2
                 ELSE public.can_manage_vehicle(vehicle_id) END))
WITH CHECK (company_id = public.current_company_id());

DROP POLICY IF EXISTS "Csak adminok törölhetnek gumikat" ON public.tires;
CREATE POLICY "tires_delete_admin" ON public.tires
FOR DELETE TO authenticated
USING (company_id = public.current_company_id() AND public.my_rank() >= 3);

-- ── MÉRÉSEK ─────────────────────────────────────────────────
DROP POLICY IF EXISTS "Cégtagok láthatják az ellenőrzéseket" ON public.inspections;
CREATE POLICY "inspections_select_scope" ON public.inspections
FOR SELECT TO authenticated USING (public.can_see_vehicle(vehicle_id));

DROP POLICY IF EXISTS "Cégtagok végezhetnek ellenőrzést" ON public.inspections;
CREATE POLICY "inspections_insert_own" ON public.inspections
FOR INSERT TO authenticated
WITH CHECK (public.can_see_vehicle(vehicle_id) AND user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Adminok és managerek frissíthetik az ellenőrzéseket" ON public.inspections;
CREATE POLICY "inspections_update_management" ON public.inspections
FOR UPDATE TO authenticated
USING (public.my_rank() >= 2 AND public.can_see_vehicle(vehicle_id));

DROP POLICY IF EXISTS "Adminok törölhetnek ellenőrzéseket" ON public.inspections;
CREATE POLICY "inspections_delete_admin" ON public.inspections
FOR DELETE TO authenticated
USING (public.my_rank() >= 3 AND public.can_see_vehicle(vehicle_id));

-- ── ABRONCS-NAPLÓ ───────────────────────────────────────────
DROP POLICY IF EXISTS "Cégtagok láthatják az abroncs naplót" ON public.tire_history;
CREATE POLICY "tire_history_select_scope" ON public.tire_history
FOR SELECT TO authenticated
USING (CASE WHEN vehicle_id IS NULL THEN public.can_view_warehouse()
            ELSE public.can_see_vehicle(vehicle_id) END);

-- ── GUMI-HATÁRÉRTÉKEK – cégszintű konfiguráció → admin/owner ─
DROP POLICY IF EXISTS "tire_specs_write_admin_manager" ON public.tire_specs;
CREATE POLICY "tire_specs_write_admin" ON public.tire_specs
FOR ALL TO authenticated
USING (company_id = public.current_company_id() AND public.my_rank() >= 3)
WITH CHECK (company_id = public.current_company_id() AND public.my_rank() >= 3);

-- ── MEGHÍVÓK – csak nálad alacsonyabb szerepkörre ───────────
DROP POLICY IF EXISTS "Adminok és managerek küldhetnek meghívókat" ON public.pending_invitations;
CREATE POLICY "invitations_insert_lower_rank" ON public.pending_invitations
FOR INSERT TO authenticated
WITH CHECK (company_id = public.get_my_company_id() AND public.my_rank() >= 2
            AND public.role_rank(role) < public.my_rank());
