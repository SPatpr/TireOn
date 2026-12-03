
-- ============================================================
-- 1. Duplikált policy-k törlése + policy-k újraalkotása
--    optimalizált (SELECT auth.uid()) mintával
-- ============================================================

-- PROFILES tábla
-- Töröljük a duplikált policy-t (signup_upsert_profiles megtartva)
DROP POLICY IF EXISTS "Allow profile upsert during signup" ON public.profiles;
-- Töröljük a Saját profil elérése-t (signup_upsert_profiles SELECT-je lefedi)
DROP POLICY IF EXISTS "Saját profil elérése" ON public.profiles;

-- Újraalkotjuk optimalizálva: signup_upsert_profiles
DROP POLICY IF EXISTS "signup_upsert_profiles" ON public.profiles;
CREATE POLICY "signup_upsert_profiles"
ON public.profiles FOR ALL
TO anon, authenticated
USING ((SELECT auth.uid()) = id)
WITH CHECK ((SELECT auth.uid()) = id);

-- Users can update own profile – optimalizálva
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
ON public.profiles FOR UPDATE
TO authenticated
USING ((SELECT auth.uid()) = id);

-- Cégtársak elérése – inline subquery, nem get_my_company_id()
DROP POLICY IF EXISTS "Cégtársak elérése" ON public.profiles;
CREATE POLICY "Cégtársak elérése"
ON public.profiles FOR SELECT
TO authenticated
USING (
  company_id = (
    SELECT p.company_id FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
  )
);

-- Admin és Menedzser csak a saját cégét szerkesztheti – optimalizálva
DROP POLICY IF EXISTS "Admin és Menedzser csak a saját cégét szerkesztheti" ON public.profiles;
CREATE POLICY "Admin és Menedzser csak a saját cégét szerkesztheti"
ON public.profiles FOR UPDATE
TO authenticated
USING (
  (SELECT p.role FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
    = ANY (ARRAY['admin'::user_role, 'manager'::user_role])
  AND
  (SELECT p.company_id FROM public.profiles p WHERE p.id = (SELECT auth.uid())) = company_id
)
WITH CHECK (
  (SELECT p.role FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
    = ANY (ARRAY['admin'::user_role, 'manager'::user_role])
  AND
  (SELECT p.company_id FROM public.profiles p WHERE p.id = (SELECT auth.uid())) = company_id
);

-- ============================================================
-- SUBSCRIPTIONS tábla
-- Duplikált INSERT policy-k törlése (signup_insert_subscriptions megtartva)
DROP POLICY IF EXISTS "Allow subscription insert during signup" ON public.subscriptions;
DROP POLICY IF EXISTS "Bejelentkezett felhasználók létrehozhatnak előfizetést" ON public.subscriptions;

-- ============================================================
-- VEHICLES tábla
-- Duplikált SELECT policy törlése
DROP POLICY IF EXISTS "Company members can see their vehicles" ON public.vehicles;
-- Duplikált INSERT policy törlése
DROP POLICY IF EXISTS "Adminok és managerek adhatnak hozzá járművet" ON public.vehicles;

-- Maradó policies újraalkotása optimalizálva
DROP POLICY IF EXISTS "Cégtagok láthatják a járműveket" ON public.vehicles;
CREATE POLICY "Cégtagok láthatják a járműveket"
ON public.vehicles FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT p.company_id FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Admins can insert vehicles" ON public.vehicles;
CREATE POLICY "Admins can insert vehicles"
ON public.vehicles FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
    AND p.company_id = vehicles.company_id
    AND p.role = ANY (ARRAY['admin'::user_role, 'manager'::user_role])
  )
);

-- ============================================================
-- DRIVER_VEHICLES tábla – optimalizálva
DROP POLICY IF EXISTS "Mindenki elérheti a kapcsolatokat" ON public.driver_vehicles;
CREATE POLICY "Mindenki elérheti a kapcsolatokat"
ON public.driver_vehicles FOR ALL
TO public
USING ((SELECT auth.role()) = 'authenticated'::text);
