
-- Cégtagok láthatják az abroncs eseménynaplót
CREATE POLICY "Cégtagok láthatják az abroncs naplót"
ON public.tire_history FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.vehicles v
    JOIN public.profiles p ON p.company_id = v.company_id
    WHERE v.id = tire_history.vehicle_id
    AND p.id = (SELECT auth.uid())
  )
);

-- Cégtagok rögzíthetnek abroncseseményt (performed_by = saját maguk)
CREATE POLICY "Cégtagok rögzíthetnek abroncseseményt"
ON public.tire_history FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.vehicles v
    JOIN public.profiles p ON p.company_id = v.company_id
    WHERE v.id = tire_history.vehicle_id
    AND p.id = (SELECT auth.uid())
  )
  AND tire_history.performed_by = (SELECT auth.uid())
);
