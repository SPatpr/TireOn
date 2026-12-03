
-- Meg kell szüntetni majd újraalkotni (search_path hozzáadás miatt)
DROP FUNCTION IF EXISTS public.get_my_company_id();

CREATE FUNCTION public.get_my_company_id()
RETURNS bigint
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT company_id FROM public.profiles WHERE id = (SELECT auth.uid());
$$;

-- Anon nem hívhatja közvetlenül
REVOKE EXECUTE ON FUNCTION public.get_my_company_id() FROM anon;

-- handle_new_user trigger függvény: közvetlen hívás megvonása
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM authenticated;
