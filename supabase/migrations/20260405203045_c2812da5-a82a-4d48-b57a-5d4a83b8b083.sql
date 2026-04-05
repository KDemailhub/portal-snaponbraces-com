
-- Fix: notifications INSERT should check user_id matches auth.uid() to prevent injection
DROP POLICY IF EXISTS "Authenticated can insert notifications" ON public.notifications;
CREATE POLICY "Authenticated can insert notifications"
ON public.notifications
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

-- Fix: remark_reactions INSERT should check user_id matches auth.uid()
DROP POLICY IF EXISTS "Authenticated can insert reactions" ON public.remark_reactions;
CREATE POLICY "Authenticated can insert reactions"
ON public.remark_reactions
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

-- Fix: audit_logs should only be readable by admins
DROP POLICY IF EXISTS "Authenticated can read audit logs" ON public.audit_logs;
CREATE POLICY "Admins can read audit logs"
ON public.audit_logs
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

-- Fix: audit_logs INSERT should only be by admins or the acting user
DROP POLICY IF EXISTS "Authenticated can insert audit logs" ON public.audit_logs;
CREATE POLICY "Authenticated can insert audit logs"
ON public.audit_logs
FOR INSERT
TO authenticated
WITH CHECK (auth.uid()::text = user_id OR public.has_role(auth.uid(), 'admin'));

-- Fix: assets DELETE policy for admin only
CREATE POLICY "Admins can delete assets"
ON public.assets
FOR DELETE
TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

-- Fix: expenses should restrict write operations to owner or admin
DROP POLICY IF EXISTS "Authenticated can insert expenses" ON public.expenses;
CREATE POLICY "Authenticated can insert expenses"
ON public.expenses
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Authenticated can update expenses" ON public.expenses;
CREATE POLICY "Authenticated can update expenses"
ON public.expenses
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Authenticated can delete expenses" ON public.expenses;
CREATE POLICY "Authenticated can delete expenses"
ON public.expenses
FOR DELETE
TO authenticated
USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));
