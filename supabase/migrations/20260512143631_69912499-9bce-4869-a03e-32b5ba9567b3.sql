-- 1. Production jobs: split upper/lower aligner counts
ALTER TABLE public.production_jobs
  ADD COLUMN IF NOT EXISTS upper_aligner_count INTEGER,
  ADD COLUMN IF NOT EXISTS lower_aligner_count INTEGER;

-- 2. Expenses: line items + multi-currency + project linkage
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS items JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS base_currency TEXT NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS fx_rate NUMERIC,
  ADD COLUMN IF NOT EXISTS patient_id UUID,
  ADD COLUMN IF NOT EXISTS production_job_id UUID,
  ADD COLUMN IF NOT EXISTS invoice_id UUID;

CREATE INDEX IF NOT EXISTS idx_expenses_patient_id ON public.expenses(patient_id) WHERE patient_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_expenses_production_job_id ON public.expenses(production_job_id) WHERE production_job_id IS NOT NULL;

-- 3. Permission resources for the new wiring
INSERT INTO public.permissions (module, action, resource, description)
SELECT v.module, v.action, v.resource, v.description
FROM (VALUES
  ('production','edit','transition_skip','Skip intermediate production stages with reason'),
  ('production','edit','transition_back','Roll back production stages with reason'),
  ('production','create','invoice','Create invoice from a production job'),
  ('clinical','create','manual','Create clinical findings/plans/execution manually (without voice)'),
  ('appointments','create','self_book','Patient may request own appointment'),
  ('aligner','manage','self_confirm','Patient may confirm own aligner change'),
  ('expenses','edit','multi_currency','Record expenses in non-base currency')
) AS v(module, action, resource, description)
WHERE NOT EXISTS (
  SELECT 1 FROM public.permissions p
  WHERE p.module = v.module AND p.action = v.action
    AND COALESCE(p.resource,'') = COALESCE(v.resource,'')
);

-- 4. Default role grants for the new permissions
WITH new_perms AS (
  SELECT id, module, action, resource FROM public.permissions
  WHERE (module, action, COALESCE(resource,'')) IN (
    ('production','edit','transition_skip'),
    ('production','edit','transition_back'),
    ('production','create','invoice'),
    ('clinical','create','manual'),
    ('appointments','create','self_book'),
    ('aligner','manage','self_confirm'),
    ('expenses','edit','multi_currency')
  )
), role_seeds AS (
  SELECT * FROM (VALUES
    ('admin','production','edit','transition_skip'),
    ('admin','production','edit','transition_back'),
    ('admin','production','create','invoice'),
    ('admin','clinical','create','manual'),
    ('admin','appointments','create','self_book'),
    ('admin','aligner','manage','self_confirm'),
    ('admin','expenses','edit','multi_currency'),
    ('coordinator','production','edit','transition_back'),
    ('coordinator','production','create','invoice'),
    ('coordinator','clinical','create','manual'),
    ('coordinator','expenses','edit','multi_currency'),
    ('production','production','edit','transition_back'),
    ('production','production','create','invoice'),
    ('doctor','clinical','create','manual'),
    ('patient','appointments','create','self_book'),
    ('patient','aligner','manage','self_confirm'),
    ('accounts','expenses','edit','multi_currency'),
    ('accounts','production','create','invoice')
  ) AS s(role, module, action, resource)
)
INSERT INTO public.role_permissions (role, permission_id)
SELECT s.role, p.id
FROM role_seeds s
JOIN new_perms p
  ON p.module = s.module AND p.action = s.action AND p.resource = s.resource
ON CONFLICT (role, permission_id) DO NOTHING;

-- 5. Tighten case_requests SELECT: scoped via assignments + linked patient
DROP POLICY IF EXISTS "Users can read accessible case requests" ON public.case_requests;
CREATE POLICY "Users can read accessible case requests"
ON public.case_requests
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR user_id = auth.uid()
  OR (patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), patient_id))
  OR EXISTS (
    SELECT 1 FROM public.user_assignments ua
    WHERE ua.user_id = auth.uid()
      AND (ua.expires_at IS NULL OR ua.expires_at > now())
      AND (
        (ua.assignment_type = 'clinic'  AND ua.assignment_value = case_requests.clinic_name)
        OR (ua.assignment_type = 'doctor' AND ua.assignment_value = case_requests.doctor_name)
        OR (ua.assignment_type = 'lab'    AND ua.assignment_value = case_requests.lab_name)
      )
  )
);
