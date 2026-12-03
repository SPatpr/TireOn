
-- A vehicles táblán nem volt UPDATE policy, ezért az RLS csendben blokkolta
-- a státusz mentését (0 sor módosult, de error sem jött vissza).

CREATE POLICY "Adminok és managerek frissíthetik a járművet"
ON public.vehicles FOR UPDATE
TO authenticated
USING (
  get_my_role() = ANY (ARRAY['admin'::user_role, 'manager'::user_role])
  AND company_id = get_my_company_id()
)
WITH CHECK (
  get_my_role() = ANY (ARRAY['admin'::user_role, 'manager'::user_role])
  AND company_id = get_my_company_id()
);

-- DELETE policy is kellhet (pl. jármű törlés a jövőben)
CREATE POLICY "Adminok törölhetnek járművet"
ON public.vehicles FOR DELETE
TO authenticated
USING (
  get_my_role() = 'admin'::user_role
  AND company_id = get_my_company_id()
);
