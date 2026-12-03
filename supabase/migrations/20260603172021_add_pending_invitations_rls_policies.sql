
-- Adminok és managerek láthatják a cégük meghívóit
CREATE POLICY "Adminok és managerek láthatják a meghívókat"
ON public.pending_invitations FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
    AND p.company_id = pending_invitations.company_id
    AND p.role = ANY (ARRAY['admin'::user_role, 'manager'::user_role])
  )
);

-- Adminok és managerek küldhetnek meghívókat
CREATE POLICY "Adminok és managerek küldhetnek meghívókat"
ON public.pending_invitations FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
    AND p.company_id = pending_invitations.company_id
    AND p.role = ANY (ARRAY['admin'::user_role, 'manager'::user_role])
  )
);

-- A meghívott felhasználó elfogadhatja a meghívást (email alapján)
CREATE POLICY "Meghívók frissítése elfogadáskor"
ON public.pending_invitations FOR UPDATE
TO authenticated
USING (
  email = (SELECT email FROM auth.users WHERE id = (SELECT auth.uid()))
);

-- Adminok törölhetnek meghívókat
CREATE POLICY "Adminok törölhetnek meghívókat"
ON public.pending_invitations FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
    AND p.company_id = pending_invitations.company_id
    AND p.role = 'admin'::user_role
  )
);
