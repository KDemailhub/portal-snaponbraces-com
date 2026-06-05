DROP POLICY IF EXISTS "Read assets (scoped)" ON public.assets;
DROP POLICY IF EXISTS "Authenticated can update assets" ON public.assets;
DROP POLICY IF EXISTS "Authenticated can insert assets" ON public.assets;

CREATE POLICY "Read assets (scoped)"
ON public.assets
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR uploaded_by = auth.uid()
  OR (case_id IS NOT NULL AND public.can_access_patient(auth.uid(), case_id))
  OR (
    case_id IS NULL
    AND (
      public.has_role(auth.uid(), 'coordinator')
      OR public.has_role(auth.uid(), 'doctor')
      OR public.has_role(auth.uid(), 'clinical')
      OR public.has_role(auth.uid(), 'production')
      OR public.has_role(auth.uid(), 'dispatch')
      OR public.has_role(auth.uid(), 'designer')
      OR public.has_role(auth.uid(), 'customer_agent')
      OR public.has_role(auth.uid(), 'accounts')
    )
  )
);

CREATE POLICY "Authenticated can update assets"
ON public.assets
FOR UPDATE
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR uploaded_by = auth.uid()
  OR (case_id IS NOT NULL AND public.can_access_patient(auth.uid(), case_id))
)
WITH CHECK (
  public.has_role(auth.uid(), 'admin')
  OR uploaded_by = auth.uid()
  OR (case_id IS NOT NULL AND public.can_access_patient(auth.uid(), case_id))
);

CREATE POLICY "Authenticated can insert assets"
ON public.assets
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_role(auth.uid(), 'admin')
  OR (
    uploaded_by = auth.uid()
    AND (
      (case_id IS NOT NULL AND public.can_access_patient(auth.uid(), case_id))
      OR (case_id IS NULL AND NOT public.has_role(auth.uid(), 'patient'))
      OR (
        case_id IS NOT NULL
        AND public.has_role(auth.uid(), 'patient')
        AND tags IS NOT NULL
        AND 'patient-upload' = ANY(tags)
      )
    )
  )
);