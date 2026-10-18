-- Step C: close cross-tenant write/read gaps on receipts and production_jobs.
-- Before-state recorded in docs/db-direct/2026-10-18-step-c-scoping.md.

-- 1. Receipts: accounts UPDATE/DELETE were bare has_role('accounts') — any
--    accounts user could modify any clinic's receipts. Scope to the same
--    invoice-access predicate used by the SELECT policy.
DROP POLICY IF EXISTS "Accounts can update receipts" ON public.receipts;
CREATE POLICY "Accounts can update receipts" ON public.receipts
FOR UPDATE TO authenticated
USING (
  has_role(auth.uid(), 'accounts')
  AND EXISTS (
    SELECT 1 FROM public.invoices i
    WHERE i.id = receipts.invoice_id
      AND (
        i.user_id = auth.uid()
        OR i.primary_user_id = auth.uid()
        OR (i.secondary_user_ids IS NOT NULL AND i.secondary_user_ids ? (auth.uid())::text)
        OR (i.patient_id IS NOT NULL AND can_access_patient(auth.uid(), i.patient_id))
      )
  )
)
WITH CHECK (
  has_role(auth.uid(), 'accounts')
  AND EXISTS (
    SELECT 1 FROM public.invoices i
    WHERE i.id = receipts.invoice_id
      AND (
        i.user_id = auth.uid()
        OR i.primary_user_id = auth.uid()
        OR (i.secondary_user_ids IS NOT NULL AND i.secondary_user_ids ? (auth.uid())::text)
        OR (i.patient_id IS NOT NULL AND can_access_patient(auth.uid(), i.patient_id))
      )
  )
);

DROP POLICY IF EXISTS "Accounts can delete receipts" ON public.receipts;
CREATE POLICY "Accounts can delete receipts" ON public.receipts
FOR DELETE TO authenticated
USING (
  has_role(auth.uid(), 'accounts')
  AND EXISTS (
    SELECT 1 FROM public.invoices i
    WHERE i.id = receipts.invoice_id
      AND (
        i.user_id = auth.uid()
        OR i.primary_user_id = auth.uid()
        OR (i.secondary_user_ids IS NOT NULL AND i.secondary_user_ids ? (auth.uid())::text)
        OR (i.patient_id IS NOT NULL AND can_access_patient(auth.uid(), i.patient_id))
      )
  )
);

-- 2. production_jobs SELECT: doctor/clinical/lab roles previously read EVERY
--    job across all tenants. Internal staff keep the board-wide read;
--    external-capable roles now only see jobs on projects they can access.
DROP POLICY IF EXISTS "Staff can read jobs" ON public.production_jobs;
CREATE POLICY "Staff can read jobs" ON public.production_jobs
FOR SELECT TO authenticated
USING (
  NOT has_role(auth.uid(), 'patient')
  AND (
    has_role(auth.uid(), 'admin')
    OR has_role(auth.uid(), 'production')
    OR has_role(auth.uid(), 'dispatch')
    OR has_role(auth.uid(), 'coordinator')
    OR has_role(auth.uid(), 'designer')
    OR assigned_designer = auth.uid()
    OR assigned_technician = auth.uid()
    OR (
      (has_role(auth.uid(), 'doctor') OR has_role(auth.uid(), 'clinical') OR has_role(auth.uid(), 'lab') OR has_role(auth.uid(), 'customer_agent'))
      AND (patient_id IS NULL OR can_access_patient(auth.uid(), patient_id))
    )
  )
);