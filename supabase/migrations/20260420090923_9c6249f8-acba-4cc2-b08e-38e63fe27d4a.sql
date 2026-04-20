-- =====================================================================
-- 1. Auto-link patient demographic email <-> patient-role auth user
-- =====================================================================

CREATE OR REPLACE FUNCTION public.link_patient_to_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid;
BEGIN
  IF NEW.contact_email IS NULL OR length(trim(NEW.contact_email)) = 0 THEN
    RETURN NEW;
  END IF;

  -- Find a profile with this email whose user has the 'patient' role
  SELECT pr.user_id INTO _uid
  FROM public.profiles pr
  JOIN public.user_roles ur ON ur.user_id = pr.user_id AND ur.role = 'patient'
  WHERE lower(pr.email) = lower(NEW.contact_email)
  LIMIT 1;

  IF _uid IS NOT NULL THEN
    INSERT INTO public.user_assignments (user_id, assignment_type, assignment_value, is_primary)
    VALUES (_uid, 'patient', NEW.id::text, true)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_link_patient_to_auth_user ON public.patients;
CREATE TRIGGER trg_link_patient_to_auth_user
AFTER INSERT OR UPDATE OF contact_email ON public.patients
FOR EACH ROW EXECUTE FUNCTION public.link_patient_to_auth_user();


CREATE OR REPLACE FUNCTION public.link_auth_user_to_patients()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- When a profile is created/updated, link any patients whose contact_email matches
  -- and whose user has the 'patient' role
  IF NEW.email IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = NEW.user_id AND role = 'patient'
  ) THEN
    INSERT INTO public.user_assignments (user_id, assignment_type, assignment_value, is_primary)
    SELECT NEW.user_id, 'patient', p.id::text, true
    FROM public.patients p
    WHERE lower(p.contact_email) = lower(NEW.email)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_link_auth_user_to_patients ON public.profiles;
CREATE TRIGGER trg_link_auth_user_to_patients
AFTER INSERT OR UPDATE OF email ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.link_auth_user_to_patients();


-- Trigger when a 'patient' role is granted (e.g. via seed script): link any matching patients
CREATE OR REPLACE FUNCTION public.link_role_to_patients()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role = 'patient' THEN
    INSERT INTO public.user_assignments (user_id, assignment_type, assignment_value, is_primary)
    SELECT NEW.user_id, 'patient', p.id::text, true
    FROM public.patients p
    JOIN public.profiles pr ON lower(pr.email) = lower(p.contact_email)
    WHERE pr.user_id = NEW.user_id
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_link_role_to_patients ON public.user_roles;
CREATE TRIGGER trg_link_role_to_patients
AFTER INSERT ON public.user_roles
FOR EACH ROW EXECUTE FUNCTION public.link_role_to_patients();


-- =====================================================================
-- 2. Backfill existing demo patient + any other matches
-- =====================================================================
INSERT INTO public.user_assignments (user_id, assignment_type, assignment_value, is_primary)
SELECT pr.user_id, 'patient', p.id::text, true
FROM public.patients p
JOIN public.profiles pr ON lower(pr.email) = lower(p.contact_email)
JOIN public.user_roles ur ON ur.user_id = pr.user_id AND ur.role = 'patient'
WHERE p.contact_email IS NOT NULL
ON CONFLICT DO NOTHING;


-- =====================================================================
-- 3. Tighten aligner_changes UPDATE policy — restrict patient self-update
--    to ONLY current ±2 stages (matches UI), enforced server-side.
-- =====================================================================
DROP POLICY IF EXISTS "changes updatable by clinical/admin or self-patient" ON public.aligner_changes;

CREATE POLICY "changes updatable by clinical/admin or self-patient"
ON public.aligner_changes
FOR UPDATE
USING (
  EXISTS (
    SELECT 1 FROM public.aligner_treatments t
    WHERE t.id = aligner_changes.treatment_id
      AND public.can_access_patient(auth.uid(), t.patient_id)
      AND (
        public.has_role(auth.uid(), 'admin')
        OR public.has_role(auth.uid(), 'doctor')
        OR public.has_role(auth.uid(), 'clinical')
        OR public.has_role(auth.uid(), 'coordinator')
        OR (
          public.has_role(auth.uid(), 'patient')
          AND abs(aligner_changes.aligner_number - t.current_aligner_number) <= 2
        )
      )
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.aligner_treatments t
    WHERE t.id = aligner_changes.treatment_id
      AND public.can_access_patient(auth.uid(), t.patient_id)
  )
);


-- =====================================================================
-- 4. Tighten assets INSERT — patient role can only insert against their
--    own assigned patient AND must include 'patient-upload' tag.
-- =====================================================================
DROP POLICY IF EXISTS "Authenticated can insert assets" ON public.assets;

CREATE POLICY "Authenticated can insert assets"
ON public.assets
FOR INSERT
WITH CHECK (
  has_role(auth.uid(), 'admin')
  OR (
    case_id IS NOT NULL
    AND can_access_patient(auth.uid(), case_id)
    AND (
      NOT has_role(auth.uid(), 'patient')
      OR (tags IS NOT NULL AND 'patient-upload' = ANY(tags))
    )
  )
  OR (case_id IS NULL AND NOT has_role(auth.uid(), 'patient'))
);


-- =====================================================================
-- 5. New notification templates (event_type, title, body, email enabled)
-- =====================================================================
INSERT INTO public.notification_templates (event_type, title_template, body_template, is_email_enabled) VALUES
  ('aligner_change_confirmed',  '{{patient_name}}: aligner #{{aligner_number}} confirmed', 'Aligner #{{aligner_number}} ({{arch}}) was confirmed on {{date}}.{{note_line}}', true),
  ('aligner_change_backtracked','{{patient_name}}: aligner #{{aligner_number}} backtracked', 'Backtracked to aligner #{{aligner_number}} ({{arch}}) on {{date}}.{{note_line}}', true),
  ('aligner_change_fasttracked','{{patient_name}}: aligner #{{aligner_number}} fast-tracked', 'Fast-tracked to aligner #{{aligner_number}} ({{arch}}) on {{date}}.{{note_line}}', true),
  ('appointment_confirmed',     'Appointment confirmed', 'Your appointment on {{date}} at {{time}} with {{provider}} is confirmed.', true),
  ('appointment_rejected',      'Appointment declined',  'Your appointment request on {{date}} at {{time}} could not be accepted. {{reason}}', true),
  ('progress_photo_uploaded',   '{{patient_name}}: progress photo uploaded', '{{patient_name}} uploaded a progress photo. {{note_line}}', true)
ON CONFLICT (event_type) DO UPDATE
  SET title_template  = EXCLUDED.title_template,
      body_template   = EXCLUDED.body_template,
      is_email_enabled = EXCLUDED.is_email_enabled;


-- =====================================================================
-- 6. Patient portal summary RPC — single round-trip for portal load
-- =====================================================================
CREATE OR REPLACE FUNCTION public.patient_portal_summary(_user_id uuid DEFAULT auth.uid())
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _pids uuid[];
  _result jsonb;
BEGIN
  IF _user_id IS NULL THEN
    RETURN jsonb_build_object('patient_ids','[]'::jsonb,'patients','[]'::jsonb);
  END IF;

  SELECT array_agg(DISTINCT assignment_value::uuid)
    INTO _pids
  FROM public.user_assignments
  WHERE user_id = _user_id
    AND assignment_type = 'patient'
    AND (expires_at IS NULL OR expires_at > now());

  IF _pids IS NULL OR array_length(_pids, 1) = 0 THEN
    RETURN jsonb_build_object('patient_ids','[]'::jsonb,'patients','[]'::jsonb);
  END IF;

  SELECT jsonb_build_object(
    'patient_ids', to_jsonb(_pids),
    'patients', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', p.id, 'patient_name', p.patient_name, 'patient_id_label', p.patient_id_label,
        'contact_email', p.contact_email, 'contact_phone', p.contact_phone,
        'doctor_name', p.doctor_name, 'clinic_name', p.clinic_name
      )) FROM public.patients p WHERE p.id = ANY(_pids)
    ), '[]'::jsonb),
    'appointments', COALESCE((
      SELECT jsonb_agg(row_to_json(a) ORDER BY a.appointment_date DESC, a.start_time DESC)
      FROM public.appointments a
      WHERE a.patient_id = ANY(_pids) AND COALESCE(a.is_deleted,false)=false
    ), '[]'::jsonb),
    'plans', COALESCE((
      SELECT jsonb_agg(row_to_json(t))
      FROM public.treatment_plan_options t
      WHERE t.patient_id = ANY(_pids) AND COALESCE(t.is_deleted,false)=false AND t.status <> 'draft'
    ), '[]'::jsonb),
    'consents', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', c.id, 'patient_id', c.patient_id, 'status', c.status, 'signed_at', c.signed_at,
        'template_id', c.template_id, 'generated_html', c.generated_html, 'created_at', c.created_at,
        'template_name', (SELECT name FROM public.consent_templates WHERE id = c.template_id)
      ))
      FROM public.patient_consents c
      WHERE c.patient_id = ANY(_pids) AND COALESCE(c.is_deleted,false)=false
    ), '[]'::jsonb),
    'procedures', COALESCE((
      SELECT jsonb_agg(row_to_json(pr))
      FROM public.procedure_records pr
      WHERE pr.patient_id = ANY(_pids) AND COALESCE(pr.is_deleted,false)=false
    ), '[]'::jsonb),
    'invoices', COALESCE((
      SELECT jsonb_agg(row_to_json(i))
      FROM public.invoices i
      WHERE i.patient_id = ANY(_pids) AND COALESCE(i.is_deleted,false)=false AND i.status <> 'draft'
    ), '[]'::jsonb),
    'receipts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', i.id, 'invoice_number', i.invoice_number, 'display_id', i.display_id,
        'patient_id', i.patient_id, 'amount_usd', i.amount_usd, 'currency_local', i.currency_local,
        'created_at', i.created_at, 'receipt_url', i.receipt_url, 'status', i.status
      ))
      FROM public.invoices i
      WHERE i.patient_id = ANY(_pids) AND COALESCE(i.is_deleted,false)=false
        AND (i.type = 'receipt' OR i.status = 'paid')
    ), '[]'::jsonb),
    'aligner_treatments', COALESCE((
      SELECT jsonb_agg(row_to_json(t))
      FROM public.aligner_treatments t
      WHERE t.patient_id = ANY(_pids)
    ), '[]'::jsonb),
    'clinical_summaries', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', cn.id, 'patient_id', cn.patient_id, 'created_at', cn.created_at,
        'note_type', cn.note_type,
        'subjective', cn.subjective, 'assessment', cn.assessment, 'plan_text', cn.plan_text
      ) ORDER BY cn.created_at DESC)
      FROM public.clinical_notes cn
      WHERE cn.patient_id = ANY(_pids) AND COALESCE(cn.is_deleted,false)=false
      LIMIT 30
    ), '[]'::jsonb),
    'notifications', COALESCE((
      SELECT jsonb_agg(row_to_json(n) ORDER BY n.created_at DESC)
      FROM public.notifications n
      WHERE n.user_id = _user_id
      LIMIT 30
    ), '[]'::jsonb)
  ) INTO _result;

  RETURN _result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.patient_portal_summary(uuid) TO authenticated;