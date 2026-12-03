-- =============================================================
-- BIZTONSÁGI AUDIT JAVÍTÁSOK (2026-07-13)
--
-- 1. driver_vehicles: cég-szintű szeparáció (eddig BÁRKI írhatta/olvashatta!)
-- 2. profiles: jogosultság-eszkaláció tiltása (saját role/company_id átírás)
-- 3. companies: idegen cégek adatai (adószám, számlázási cím) nem olvashatók
-- 4. subscriptions: idegen cégnek nem szúrható be előfizetés + saját olvasható
-- 5. tires: kereszt-cég jármű-hozzárendelés tiltása + company_id auto-fill
-- 6. tire_history: raktári (jármű nélküli) esemény naplózható legyen
-- 7. owner szerepkör pótlása (pending_invitations, inspections)
-- 8. set_vehicle_drivers RPC: atomikus sofőr-hozzárendelés
-- =============================================================

-- ─────────────────────────────────────────────────────────────
-- 1. DRIVER_VEHICLES – tenant izoláció (KRITIKUS)
-- A régi policy: bármely bejelentkezett user, bármely cég kapcsolataihoz.
-- ─────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Mindenki elérheti a kapcsolatokat" ON public.driver_vehicles;

CREATE POLICY "dv_select_company" ON public.driver_vehicles
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.vehicles v
    WHERE v.id = driver_vehicles.vehicle_id
      AND v.company_id = public.get_my_company_id()
  )
);

CREATE POLICY "dv_insert_management" ON public.driver_vehicles
FOR INSERT TO authenticated
WITH CHECK (
  public.get_my_role() = ANY (ARRAY['owner','admin','manager']::user_role[])
  AND EXISTS (
    SELECT 1 FROM public.vehicles v
    WHERE v.id = driver_vehicles.vehicle_id
      AND v.company_id = public.get_my_company_id()
  )
  AND EXISTS (
    SELECT 1 FROM public.profiles pr
    WHERE pr.id = driver_vehicles.profile_id
      AND pr.company_id = public.get_my_company_id()
  )
);

CREATE POLICY "dv_delete_management" ON public.driver_vehicles
FOR DELETE TO authenticated
USING (
  public.get_my_role() = ANY (ARRAY['owner','admin','manager']::user_role[])
  AND EXISTS (
    SELECT 1 FROM public.vehicles v
    WHERE v.id = driver_vehicles.vehicle_id
      AND v.company_id = public.get_my_company_id()
  )
);

-- ─────────────────────────────────────────────────────────────
-- 2. PROFILES – privilégium-eszkaláció tiltása (KRITIKUS)
-- A "signup_upsert_profiles" (auth.uid() = id) miatt bárki átírhatta a
-- SAJÁT role/company_id mezőjét (sofőr → owner; cég-váltás!). A policy a
-- signuphoz kell, ezért trigger véd: role/company_id csak akkor változhat,
-- ha (a) signup-befejezés (régi company_id IS NULL), vagy (b) a hívó a
-- cég vezetése (owner/admin/manager) és a cég nem változik.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.prevent_profile_priv_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Service-role / szerveroldali folyamatok (auth.uid() nincs) szabadok
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.company_id IS DISTINCT FROM OLD.company_id THEN

    -- (a) Signup-befejezés: még nem volt cég → beállítható
    IF OLD.company_id IS NULL THEN
      RETURN NEW;
    END IF;

    -- (b) Cégvezetés módosít, a cégen BELÜL (cég-váltás soha)
    IF NEW.company_id = OLD.company_id
       AND EXISTS (
         SELECT 1 FROM public.profiles p
         WHERE p.id = auth.uid()
           AND p.company_id = OLD.company_id
           AND p.role = ANY (ARRAY['owner','admin','manager']::user_role[])
       ) THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Szerepkör vagy cég módosítása nem engedélyezett!';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_priv_escalation ON public.profiles;
CREATE TRIGGER trg_profiles_priv_escalation
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_priv_escalation();

-- ─────────────────────────────────────────────────────────────
-- 3. COMPANIES – idegen cégadatok elrejtése (MAGAS)
-- Régi: USING (true) → adószám, számlázási cím, stripe_customer_id
-- minden (akár anonim) usernek olvasható volt.
-- Új: saját cég, VAGY cég-nélküli (signup közbeni) bejelentkezett user
-- (az INSERT ... RETURNING miatt kell). Anon többé nem olvas semmit.
-- ─────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "signup_select_companies" ON public.companies;

CREATE POLICY "companies_select_own_or_signup" ON public.companies
FOR SELECT TO authenticated
USING (
  id = public.current_company_id()
  OR public.current_company_id() IS NULL
);

-- ─────────────────────────────────────────────────────────────
-- 4. SUBSCRIPTIONS – beszúrás-korlátozás + saját olvasás (MAGAS)
-- Régi INSERT: CHECK (true) → bárki bármely cégnek szúrhatott be
-- (akár 'active') előfizetést → jövőbeli paywall megkerülhető.
-- SELECT policy nem volt → a webes kapu nem tudta beolvasni a plan_id-t.
-- ─────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "signup_insert_subscriptions" ON public.subscriptions;

CREATE POLICY "subscriptions_insert_signup" ON public.subscriptions
FOR INSERT TO authenticated
WITH CHECK (
  -- csak olyan cégnek, amelynek még NINCS előfizetése (signup-lépés)
  NOT EXISTS (
    SELECT 1 FROM public.subscriptions s
    WHERE s.company_id = subscriptions.company_id
  )
  -- és a hívó vagy cég-nélküli (signup), vagy a sajátjának szúr be
  AND (
    public.current_company_id() IS NULL
    OR public.current_company_id() = company_id
  )
);

CREATE POLICY "subscriptions_select_own" ON public.subscriptions
FOR SELECT TO authenticated
USING (company_id = public.current_company_id());

-- ─────────────────────────────────────────────────────────────
-- 5. TIRES – jármű és gumi cég-egyezés + company_id auto-fill (KÖZEPES)
-- Enélkül egy manager a saját gumiját idegen cég járművére "szerelhette"
-- (tires.vehicle_id nem volt cég-ellenőrzött). Bónusz: ha az upsert nem
-- ad company_id-t (updateTireData insert ága), a járműből pótoljuk.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.enforce_tire_vehicle_company()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.vehicle_id IS NOT NULL THEN
    -- company_id pótlása a járműből, ha hiányzik
    IF NEW.company_id IS NULL THEN
      SELECT v.company_id INTO NEW.company_id
      FROM public.vehicles v WHERE v.id = NEW.vehicle_id;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.vehicles v
      WHERE v.id = NEW.vehicle_id AND v.company_id = NEW.company_id
    ) THEN
      RAISE EXCEPTION 'A gumi és a jármű nem ugyanahhoz a céghez tartozik!';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tire_vehicle_company ON public.tires;
CREATE TRIGGER trg_tire_vehicle_company
BEFORE INSERT OR UPDATE ON public.tires
FOR EACH ROW EXECUTE FUNCTION public.enforce_tire_vehicle_company();

-- ─────────────────────────────────────────────────────────────
-- 6. TIRE_HISTORY – raktári esemény (vehicle_id NULL) naplózhatósága
-- Az addTireToWarehouse 'stock_in' naplója eddig csendben elhasalt,
-- mert az INSERT policy kötelezően járműhöz kötött.
-- ─────────────────────────────────────────────────────────────
CREATE POLICY "Cégtagok rögzíthetnek raktári abroncseseményt" ON public.tire_history
FOR INSERT TO authenticated
WITH CHECK (
  vehicle_id IS NULL
  AND performed_by = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.tires t
    WHERE t.id = tire_history.tire_id
      AND t.company_id = public.get_my_company_id()
  )
);

-- ─────────────────────────────────────────────────────────────
-- 7. OWNER szerepkör pótlása (konzisztencia)
-- ─────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Adminok és managerek küldhetnek meghívókat" ON public.pending_invitations;
CREATE POLICY "Adminok és managerek küldhetnek meghívókat" ON public.pending_invitations
FOR INSERT TO authenticated
WITH CHECK (EXISTS (
  SELECT 1 FROM public.profiles p
  WHERE p.id = (SELECT auth.uid())
    AND p.company_id = pending_invitations.company_id
    AND p.role = ANY (ARRAY['owner','admin','manager']::user_role[])
));

DROP POLICY IF EXISTS "Adminok és managerek láthatják a meghívókat" ON public.pending_invitations;
CREATE POLICY "Adminok és managerek láthatják a meghívókat" ON public.pending_invitations
FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.profiles p
  WHERE p.id = (SELECT auth.uid())
    AND p.company_id = pending_invitations.company_id
    AND p.role = ANY (ARRAY['owner','admin','manager']::user_role[])
));

DROP POLICY IF EXISTS "Adminok törölhetnek meghívókat" ON public.pending_invitations;
CREATE POLICY "Adminok törölhetnek meghívókat" ON public.pending_invitations
FOR DELETE TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.profiles p
  WHERE p.id = (SELECT auth.uid())
    AND p.company_id = pending_invitations.company_id
    AND p.role = ANY (ARRAY['owner','admin']::user_role[])
));

DROP POLICY IF EXISTS "Adminok és managerek frissíthetik az ellenőrzéseket" ON public.inspections;
CREATE POLICY "Adminok és managerek frissíthetik az ellenőrzéseket" ON public.inspections
FOR UPDATE TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.vehicles v
  JOIN public.profiles p ON p.company_id = v.company_id
  WHERE v.id = inspections.vehicle_id
    AND p.id = (SELECT auth.uid())
    AND p.role = ANY (ARRAY['owner','admin','manager']::user_role[])
));

DROP POLICY IF EXISTS "Adminok törölhetnek ellenőrzéseket" ON public.inspections;
CREATE POLICY "Adminok törölhetnek ellenőrzéseket" ON public.inspections
FOR DELETE TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.vehicles v
  JOIN public.profiles p ON p.company_id = v.company_id
  WHERE v.id = inspections.vehicle_id
    AND p.id = (SELECT auth.uid())
    AND p.role = ANY (ARRAY['owner','admin']::user_role[])
));

-- ─────────────────────────────────────────────────────────────
-- 8. SET_VEHICLE_DRIVERS RPC – atomikus sofőr-hozzárendelés
-- A kliens eddig delete → insert két lépésben csinálta: ha az insert
-- elhasalt, MINDEN hozzárendelés elveszett. Ez a függvény egy
-- tranzakcióban végzi; SECURITY INVOKER → az RLS érvényben marad.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_vehicle_drivers(
  p_vehicle_id integer,
  p_driver_ids uuid[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  DELETE FROM driver_vehicles WHERE vehicle_id = p_vehicle_id;
  IF p_driver_ids IS NOT NULL AND array_length(p_driver_ids, 1) > 0 THEN
    INSERT INTO driver_vehicles (vehicle_id, profile_id)
    SELECT p_vehicle_id, unnest(p_driver_ids);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_vehicle_drivers(integer, uuid[]) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.set_vehicle_drivers(integer, uuid[]) TO authenticated;
