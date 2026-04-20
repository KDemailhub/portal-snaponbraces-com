-- 1) Tighten notifications INSERT: previously WITH CHECK (true) — anyone could spam any user.
DROP POLICY IF EXISTS "Authenticated can insert notifications" ON public.notifications;

CREATE POLICY "Admins can insert notifications"
ON public.notifications
FOR INSERT
TO authenticated
WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Service role bypasses RLS automatically, so edge functions using the service-role key
-- continue to work. Triggers using SECURITY DEFINER functions also continue to work.

-- 2) Helpful composite indexes (no-op if already there)
CREATE INDEX IF NOT EXISTS idx_aligner_treatments_patient_status
  ON public.aligner_treatments(patient_id, status);

CREATE INDEX IF NOT EXISTS idx_aligner_changes_treatment_aligner
  ON public.aligner_changes(treatment_id, aligner_number);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON public.notifications(user_id, created_at DESC);
