
-- A "Cégtársak elérése" policy inline subqueryt használt profiles-on belül
-- egy profiles policy-ban, ami végtelen rekurziót okozott.
-- A fix: visszaállítjuk a SECURITY DEFINER get_my_company_id() függvényt,
-- amely megkerüli az RLS-t, így nem rekurzál.

DROP POLICY IF EXISTS "Cégtársak elérése" ON public.profiles;
CREATE POLICY "Cégtársak elérése"
ON public.profiles FOR SELECT
TO authenticated
USING (company_id = get_my_company_id());

-- Az "Admin és Menedzser" UPDATE policy szintén profiles-t olvasott subqueryben.
-- Létrehozunk egy get_my_role() SECURITY DEFINER függvényt, és azt használjuk.
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS user_role
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = (SELECT auth.uid());
$$;

REVOKE EXECUTE ON FUNCTION public.get_my_role() FROM anon;

DROP POLICY IF EXISTS "Admin és Menedzser csak a saját cégét szerkesztheti" ON public.profiles;
CREATE POLICY "Admin és Menedzser csak a saját cégét szerkesztheti"
ON public.profiles FOR UPDATE
TO authenticated
USING (
  get_my_role() = ANY (ARRAY['admin'::user_role, 'manager'::user_role])
  AND get_my_company_id() = company_id
)
WITH CHECK (
  get_my_role() = ANY (ARRAY['admin'::user_role, 'manager'::user_role])
  AND get_my_company_id() = company_id
);
