
-- Tighten phases SELECT
DROP POLICY IF EXISTS "Authenticated can read phases" ON public.phases;
CREATE POLICY "Users can read accessible phases"
ON public.phases
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR public.can_access_patient(auth.uid(), patient_id)
);

-- Tighten phases INSERT
DROP POLICY IF EXISTS "Authenticated can insert phases" ON public.phases;
CREATE POLICY "Users can insert phases"
ON public.phases
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_role(auth.uid(), 'admin')
  OR public.can_access_patient(auth.uid(), patient_id)
);

-- Tighten phases UPDATE
DROP POLICY IF EXISTS "Authenticated can update phases" ON public.phases;
CREATE POLICY "Users can update accessible phases"
ON public.phases
FOR UPDATE
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR public.can_access_patient(auth.uid(), patient_id)
);

-- Tighten phases DELETE
DROP POLICY IF EXISTS "Authenticated can delete phases" ON public.phases;
CREATE POLICY "Admins can delete phases"
ON public.phases
FOR DELETE
TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

-- Create helper to check plan access via phase -> patient
CREATE OR REPLACE FUNCTION public.can_access_plan(_user_id uuid, _phase_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM phases ph
    WHERE ph.id = _phase_id
    AND (
      public.has_role(_user_id, 'admin')
      OR public.can_access_patient(_user_id, ph.patient_id)
    )
  )
$$;

-- Tighten treatment_plans SELECT
DROP POLICY IF EXISTS "Authenticated can read plans" ON public.treatment_plans;
CREATE POLICY "Users can read accessible plans"
ON public.treatment_plans
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR public.can_access_plan(auth.uid(), phase_id)
);

-- Tighten treatment_plans INSERT
DROP POLICY IF EXISTS "Authenticated can insert plans" ON public.treatment_plans;
CREATE POLICY "Users can insert plans"
ON public.treatment_plans
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_role(auth.uid(), 'admin')
  OR public.can_access_plan(auth.uid(), phase_id)
);

-- Tighten treatment_plans UPDATE
DROP POLICY IF EXISTS "Authenticated can update plans" ON public.treatment_plans;
CREATE POLICY "Users can update accessible plans"
ON public.treatment_plans
FOR UPDATE
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR public.can_access_plan(auth.uid(), phase_id)
);

-- Tighten treatment_plans DELETE
DROP POLICY IF EXISTS "Authenticated can delete plans" ON public.treatment_plans;
CREATE POLICY "Admins can delete plans"
ON public.treatment_plans
FOR DELETE
TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

-- Tighten plan_sections using plan -> phase -> patient chain
-- Create helper for section access
CREATE OR REPLACE FUNCTION public.can_access_plan_by_id(_user_id uuid, _plan_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM treatment_plans tp
    JOIN phases ph ON ph.id = tp.phase_id
    WHERE tp.id = _plan_id
    AND (
      public.has_role(_user_id, 'admin')
      OR public.can_access_patient(_user_id, ph.patient_id)
    )
  )
$$;

-- Tighten plan_sections SELECT
DROP POLICY IF EXISTS "Authenticated can read sections" ON public.plan_sections;
CREATE POLICY "Users can read accessible sections"
ON public.plan_sections
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR public.can_access_plan_by_id(auth.uid(), plan_id)
);

-- Tighten plan_sections INSERT
DROP POLICY IF EXISTS "Authenticated can insert sections" ON public.plan_sections;
CREATE POLICY "Users can insert sections"
ON public.plan_sections
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_role(auth.uid(), 'admin')
  OR public.can_access_plan_by_id(auth.uid(), plan_id)
);

-- Tighten plan_sections UPDATE
DROP POLICY IF EXISTS "Authenticated can update sections" ON public.plan_sections;
CREATE POLICY "Users can update accessible sections"
ON public.plan_sections
FOR UPDATE
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR public.can_access_plan_by_id(auth.uid(), plan_id)
);

-- Tighten plan_sections DELETE
DROP POLICY IF EXISTS "Authenticated can delete sections" ON public.plan_sections;
CREATE POLICY "Users can delete sections"
ON public.plan_sections
FOR DELETE
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR public.can_access_plan_by_id(auth.uid(), plan_id)
);

-- Tighten plan_remarks SELECT
DROP POLICY IF EXISTS "Authenticated can read remarks" ON public.plan_remarks;
CREATE POLICY "Users can read accessible remarks"
ON public.plan_remarks
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR public.can_access_plan_by_id(auth.uid(), plan_id)
);

-- Tighten plan_remarks INSERT
DROP POLICY IF EXISTS "Authenticated can insert remarks" ON public.plan_remarks;
CREATE POLICY "Users can insert own remarks"
ON public.plan_remarks
FOR INSERT
TO authenticated
WITH CHECK (
  user_id = auth.uid()
  AND public.can_access_plan_by_id(auth.uid(), plan_id)
);
