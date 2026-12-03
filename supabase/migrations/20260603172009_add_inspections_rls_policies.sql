
-- Cégtagok láthatják a saját cégük ellenőrzéseit
CREATE POLICY "Cégtagok láthatják az ellenőrzéseket"
ON public.inspections FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.vehicles v
    JOIN public.profiles p ON p.company_id = v.company_id
    WHERE v.id = inspections.vehicle_id
    AND p.id = (SELECT auth.uid())
  )
);

-- Cégtagok végezhetnek ellenőrzést (user_id = saját maguk)
CREATE POLICY "Cégtagok végezhetnek ellenőrzést"
ON public.inspections FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.vehicles v
    JOIN public.profiles p ON p.company_id = v.company_id
    WHERE v.id = inspections.vehicle_id
    AND p.id = (SELECT auth.uid())
  )
  AND inspections.user_id = (SELECT auth.uid())
);

-- Adminok és managerek frissíthetik az ellenőrzéseket
CREATE POLICY "Adminok és managerek frissíthetik az ellenőrzéseket"
ON public.inspections FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.vehicles v
    JOIN public.profiles p ON p.company_id = v.company_id
    WHERE v.id = inspections.vehicle_id
    AND p.id = (SELECT auth.uid())
    AND p.role = ANY (ARRAY['admin'::user_role, 'manager'::user_role])
  )
);

-- Adminok törölhetnek ellenőrzéseket
CREATE POLICY "Adminok törölhetnek ellenőrzéseket"
ON public.inspections FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.vehicles v
    JOIN public.profiles p ON p.company_id = v.company_id
    WHERE v.id = inspections.vehicle_id
    AND p.id = (SELECT auth.uid())
    AND p.role = 'admin'::user_role
  )
);
