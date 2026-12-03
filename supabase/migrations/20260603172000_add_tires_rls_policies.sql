
-- Cégtagok láthatják a saját cégük járműveinek gumiját
CREATE POLICY "Cégtagok láthatják a gumikat"
ON public.tires FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.vehicles v
    JOIN public.profiles p ON p.company_id = v.company_id
    WHERE v.id = tires.vehicle_id
    AND p.id = (SELECT auth.uid())
  )
);

-- Adminok és managerek adhatnak hozzá gumikat
CREATE POLICY "Adminok és managerek adhatnak hozzá gumikat"
ON public.tires FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.vehicles v
    JOIN public.profiles p ON p.company_id = v.company_id
    WHERE v.id = tires.vehicle_id
    AND p.id = (SELECT auth.uid())
    AND p.role = ANY (ARRAY['admin'::user_role, 'manager'::user_role])
  )
);

-- Adminok és managerek frissíthetik a gumikat
CREATE POLICY "Adminok és managerek frissíthetik a gumikat"
ON public.tires FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.vehicles v
    JOIN public.profiles p ON p.company_id = v.company_id
    WHERE v.id = tires.vehicle_id
    AND p.id = (SELECT auth.uid())
    AND p.role = ANY (ARRAY['admin'::user_role, 'manager'::user_role])
  )
);

-- Csak adminok törölhetnek gumikat
CREATE POLICY "Csak adminok törölhetnek gumikat"
ON public.tires FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.vehicles v
    JOIN public.profiles p ON p.company_id = v.company_id
    WHERE v.id = tires.vehicle_id
    AND p.id = (SELECT auth.uid())
    AND p.role = 'admin'::user_role
  )
);
