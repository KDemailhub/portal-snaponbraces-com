
-- Step 1: Create security definer function to check patient access
-- This mirrors the client-side checkAccess logic exactly
CREATE OR REPLACE FUNCTION public.can_access_patient(_user_id uuid, _patient_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM patients p
    WHERE p.id = _patient_id
    AND (
      p.user_id = _user_id
      OR p.primary_user_id = _user_id
      OR p.secondary_user_id = _user_id
      OR EXISTS (
        SELECT 1 FROM user_assignments ua
        WHERE ua.user_id = _user_id
        AND (ua.expires_at IS NULL OR ua.expires_at > now())
        AND (
          (ua.assignment_type = 'clinic' AND ua.assignment_value = p.clinic_name)
          OR (ua.assignment_type = 'lab' AND ua.assignment_value = p.lab_name)
          OR (ua.assignment_type = 'company' AND ua.assignment_value = p.company_name)
          OR (ua.assignment_type = 'doctor' AND ua.assignment_value = p.doctor_name)
          OR (ua.assignment_type = 'patient' AND ua.assignment_value = p.id::text)
        )
      )
    )
  )
$$;

-- Step 2: Tighten patients SELECT
DROP POLICY IF EXISTS "Authenticated can read patients" ON public.patients;
CREATE POLICY "Users can read accessible patients"
ON public.patients
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR user_id = auth.uid()
  OR primary_user_id = auth.uid()
  OR secondary_user_id = auth.uid()
  OR public.can_access_patient(auth.uid(), id)
);

-- Tighten patients INSERT (must be admin or set yourself as user_id)
DROP POLICY IF EXISTS "Authenticated can insert patients" ON public.patients;
CREATE POLICY "Users can insert patients"
ON public.patients
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_role(auth.uid(), 'admin')
  OR user_id = auth.uid()
);

-- Tighten patients UPDATE
DROP POLICY IF EXISTS "Authenticated can update patients" ON public.patients;
CREATE POLICY "Users can update accessible patients"
ON public.patients
FOR UPDATE
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR public.can_access_patient(auth.uid(), id)
);

-- Tighten patients DELETE (admin only)
DROP POLICY IF EXISTS "Authenticated can delete patients" ON public.patients;
CREATE POLICY "Admins can delete patients"
ON public.patients
FOR DELETE
TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

-- Step 3: Tighten invoices SELECT
DROP POLICY IF EXISTS "Authenticated can read invoices" ON public.invoices;
CREATE POLICY "Users can read accessible invoices"
ON public.invoices
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR user_id = auth.uid()
  OR primary_user_id = auth.uid()
  OR (secondary_user_ids IS NOT NULL AND secondary_user_ids::jsonb ? auth.uid()::text)
  OR (patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), patient_id))
);

-- Tighten invoices INSERT
DROP POLICY IF EXISTS "Authenticated can insert invoices" ON public.invoices;
CREATE POLICY "Users can insert invoices"
ON public.invoices
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_role(auth.uid(), 'admin')
  OR user_id = auth.uid()
);

-- Tighten invoices UPDATE
DROP POLICY IF EXISTS "Authenticated can update invoices" ON public.invoices;
CREATE POLICY "Users can update accessible invoices"
ON public.invoices
FOR UPDATE
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR user_id = auth.uid()
  OR primary_user_id = auth.uid()
);

-- Tighten invoices DELETE
DROP POLICY IF EXISTS "Authenticated can delete invoices" ON public.invoices;
CREATE POLICY "Admins can delete invoices"
ON public.invoices
FOR DELETE
TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

-- Step 4: Tighten case_requests SELECT
DROP POLICY IF EXISTS "Users can read own case requests" ON public.case_requests;
CREATE POLICY "Users can read accessible case requests"
ON public.case_requests
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR user_id = auth.uid()
);

-- Tighten case_requests INSERT
DROP POLICY IF EXISTS "Authenticated can insert case requests" ON public.case_requests;
CREATE POLICY "Users can insert own case requests"
ON public.case_requests
FOR INSERT
TO authenticated
WITH CHECK (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- Tighten case_requests UPDATE
DROP POLICY IF EXISTS "Authenticated can update case requests" ON public.case_requests;
CREATE POLICY "Users can update own case requests"
ON public.case_requests
FOR UPDATE
TO authenticated
USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- Tighten case_requests DELETE
DROP POLICY IF EXISTS "Authenticated can delete case requests" ON public.case_requests;
CREATE POLICY "Users can delete own case requests"
ON public.case_requests
FOR DELETE
TO authenticated
USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- Step 5: Tighten receipts SELECT (via invoice access)
DROP POLICY IF EXISTS "Authenticated can read receipts" ON public.receipts;
CREATE POLICY "Users can read accessible receipts"
ON public.receipts
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR EXISTS (
    SELECT 1 FROM invoices i
    WHERE i.id = invoice_id
    AND (
      i.user_id = auth.uid()
      OR i.primary_user_id = auth.uid()
      OR (i.secondary_user_ids IS NOT NULL AND i.secondary_user_ids::jsonb ? auth.uid()::text)
      OR (i.patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), i.patient_id))
    )
  )
);

-- Tighten receipts INSERT
DROP POLICY IF EXISTS "Authenticated can insert receipts" ON public.receipts;
CREATE POLICY "Authenticated can insert receipts"
ON public.receipts
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_role(auth.uid(), 'admin')
  OR EXISTS (
    SELECT 1 FROM invoices i WHERE i.id = invoice_id AND (i.user_id = auth.uid() OR i.primary_user_id = auth.uid())
  )
);

-- Step 6: Tighten communications SELECT
DROP POLICY IF EXISTS "Authenticated can read communications" ON public.communications;
CREATE POLICY "Users can read accessible communications"
ON public.communications
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR sender_id = auth.uid()
  OR (case_id IS NOT NULL AND public.can_access_patient(auth.uid(), case_id))
);

-- Tighten communications INSERT
DROP POLICY IF EXISTS "Authenticated can insert communications" ON public.communications;
CREATE POLICY "Authenticated can insert communications"
ON public.communications
FOR INSERT
TO authenticated
WITH CHECK (sender_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- Step 7: Tighten tasks
DROP POLICY IF EXISTS "Authenticated can read tasks" ON public.tasks;
CREATE POLICY "Users can read accessible tasks"
ON public.tasks
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR created_by = auth.uid()
  OR assigned_to = auth.uid()
  OR public.can_access_patient(auth.uid(), patient_id)
);

DROP POLICY IF EXISTS "Authenticated can insert tasks" ON public.tasks;
CREATE POLICY "Users can insert tasks"
ON public.tasks
FOR INSERT
TO authenticated
WITH CHECK (created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Authenticated can update tasks" ON public.tasks;
CREATE POLICY "Users can update accessible tasks"
ON public.tasks
FOR UPDATE
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR created_by = auth.uid()
  OR assigned_to = auth.uid()
);

DROP POLICY IF EXISTS "Authenticated can delete tasks" ON public.tasks;
CREATE POLICY "Users can delete own tasks"
ON public.tasks
FOR DELETE
TO authenticated
USING (created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- Step 8: Tighten expenses SELECT
DROP POLICY IF EXISTS "Authenticated can read expenses" ON public.expenses;
CREATE POLICY "Users can read accessible expenses"
ON public.expenses
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR user_id = auth.uid()
  OR (patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), patient_id))
);

-- Step 9: Tighten assets SELECT
DROP POLICY IF EXISTS "Authenticated can read assets" ON public.assets;
CREATE POLICY "Users can read accessible assets"
ON public.assets
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR (case_id IS NOT NULL AND public.can_access_patient(auth.uid(), case_id))
  OR case_id IS NULL
);

-- Tighten assets INSERT
DROP POLICY IF EXISTS "Authenticated can insert assets" ON public.assets;
CREATE POLICY "Authenticated can insert assets"
ON public.assets
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_role(auth.uid(), 'admin')
  OR (case_id IS NOT NULL AND public.can_access_patient(auth.uid(), case_id))
  OR case_id IS NULL
);

-- Tighten assets UPDATE
DROP POLICY IF EXISTS "Authenticated can update assets" ON public.assets;
CREATE POLICY "Authenticated can update assets"
ON public.assets
FOR UPDATE
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR (case_id IS NOT NULL AND public.can_access_patient(auth.uid(), case_id))
);
