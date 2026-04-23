-- 1. Drop leftover public SELECT policy on case-files storage bucket.
DROP POLICY IF EXISTS "Anyone can view case files" ON storage.objects;

-- 2. Restrict settings_entities SELECT to admin only.
DROP POLICY IF EXISTS "Authenticated can read entities" ON public.settings_entities;
CREATE POLICY "Admins can read entities"
  ON public.settings_entities
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- 3. Admin SELECT for email audit tables.
DROP POLICY IF EXISTS "Admins can read email send log" ON public.email_send_log;
CREATE POLICY "Admins can read email send log"
  ON public.email_send_log
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can read suppressed emails" ON public.suppressed_emails;
CREATE POLICY "Admins can read suppressed emails"
  ON public.suppressed_emails
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- 4. Tighten aligner_changes UPDATE WITH CHECK to mirror USING.
DROP POLICY IF EXISTS "changes updatable by clinical/admin or self-patient" ON public.aligner_changes;
CREATE POLICY "changes updatable by clinical/admin or self-patient"
  ON public.aligner_changes
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.aligner_treatments t
      WHERE t.id = aligner_changes.treatment_id
        AND (
          public.has_role(auth.uid(), 'admin')
          OR public.has_role(auth.uid(), 'doctor')
          OR public.has_role(auth.uid(), 'clinical')
          OR (
            public.has_role(auth.uid(), 'patient')
            AND public.can_access_patient(auth.uid(), t.patient_id)
            AND aligner_changes.aligner_number BETWEEN t.current_aligner_number - 2 AND t.current_aligner_number + 2
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.aligner_treatments t
      WHERE t.id = aligner_changes.treatment_id
        AND (
          public.has_role(auth.uid(), 'admin')
          OR public.has_role(auth.uid(), 'doctor')
          OR public.has_role(auth.uid(), 'clinical')
          OR (
            public.has_role(auth.uid(), 'patient')
            AND public.can_access_patient(auth.uid(), t.patient_id)
            AND aligner_changes.aligner_number BETWEEN t.current_aligner_number - 2 AND t.current_aligner_number + 2
          )
        )
    )
  );

-- 5. Explicitly block patient role from reading production jobs.
DROP POLICY IF EXISTS "Staff can read jobs" ON public.production_jobs;
CREATE POLICY "Staff can read jobs"
  ON public.production_jobs
  FOR SELECT
  TO authenticated
  USING (
    NOT public.has_role(auth.uid(), 'patient')
    AND (
      public.has_role(auth.uid(), 'admin')
      OR public.has_role(auth.uid(), 'doctor')
      OR public.has_role(auth.uid(), 'clinical')
      OR public.has_role(auth.uid(), 'production')
      OR public.has_role(auth.uid(), 'dispatch')
      OR public.has_role(auth.uid(), 'lab')
    )
  );