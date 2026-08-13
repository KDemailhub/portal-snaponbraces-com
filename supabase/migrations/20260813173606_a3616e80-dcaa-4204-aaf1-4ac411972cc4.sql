-- =========================================================
-- PART J — IDENTITY BACKBONE (structure only)
-- =========================================================

-- 0. Name normalisation helper -----------------------------
CREATE OR REPLACE FUNCTION public.norm_entity_name(_txt text)
RETURNS text LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$ SELECT nullif(lower(btrim(regexp_replace(coalesce(_txt,''), '\s+', ' ', 'g'))), '') $$;

-- 1. Organisations (tenant identity) -----------------------
CREATE TABLE IF NOT EXISTS public.organisations (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  slug text,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.organisations TO authenticated;
GRANT ALL ON public.organisations TO service_role;
ALTER TABLE public.organisations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_read_authenticated" ON public.organisations
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "org_admin_manage" ON public.organisations
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER update_organisations_updated_at BEFORE UPDATE ON public.organisations
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.organisations (name, slug, is_default)
SELECT 'Snapon Braces', 'snapon-braces', true
WHERE NOT EXISTS (SELECT 1 FROM public.organisations);

-- 2. settings_entities: org, internal/external flags, code --
ALTER TABLE public.settings_entities
  ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.organisations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_tenant boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_vendor boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS entity_code text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE public.settings_entities
   SET org_id = (SELECT id FROM public.organisations WHERE is_default LIMIT 1)
 WHERE org_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_settings_entities_name
  ON public.settings_entities (org_id, entity_type, public.norm_entity_name(entity_name))
  WHERE coalesce(is_deleted, false) = false;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_settings_entities_code
  ON public.settings_entities (org_id, entity_code)
  WHERE entity_code IS NOT NULL AND coalesce(is_deleted, false) = false;

CREATE INDEX IF NOT EXISTS idx_settings_entities_norm_name
  ON public.settings_entities (public.norm_entity_name(entity_name));

-- 3. entity_users: one person, one identity (login optional)
CREATE TABLE IF NOT EXISTS public.entity_users (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  entity_id uuid NOT NULL REFERENCES public.settings_entities(id) ON DELETE CASCADE,
  user_id uuid,
  role text,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_id, user_id)
);
GRANT SELECT ON public.entity_users TO authenticated;
GRANT ALL ON public.entity_users TO service_role;
ALTER TABLE public.entity_users ENABLE ROW LEVEL SECURITY;
CREATE POLICY "entity_users_read_authenticated" ON public.entity_users
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "entity_users_admin_manage" ON public.entity_users
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER update_entity_users_updated_at BEFORE UPDATE ON public.entity_users
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE INDEX IF NOT EXISTS idx_entity_users_user ON public.entity_users(user_id);
CREATE INDEX IF NOT EXISTS idx_entity_users_entity ON public.entity_users(entity_id);

-- 4. entity_affiliations: doctor works at several clinics ---
CREATE TABLE IF NOT EXISTS public.entity_affiliations (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  doctor_id uuid NOT NULL REFERENCES public.settings_entities(id) ON DELETE CASCADE,
  clinic_id uuid NOT NULL REFERENCES public.settings_entities(id) ON DELETE CASCADE,
  is_primary boolean NOT NULL DEFAULT false,
  started_on date,
  ended_on date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.entity_affiliations TO authenticated;
GRANT ALL ON public.entity_affiliations TO service_role;
ALTER TABLE public.entity_affiliations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "entity_affiliations_read_authenticated" ON public.entity_affiliations
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "entity_affiliations_admin_manage" ON public.entity_affiliations
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER update_entity_affiliations_updated_at BEFORE UPDATE ON public.entity_affiliations
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE UNIQUE INDEX IF NOT EXISTS uniq_affiliation_active
  ON public.entity_affiliations (doctor_id, clinic_id) WHERE ended_on IS NULL;

CREATE OR REPLACE FUNCTION public.validate_entity_affiliation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d text; c text;
BEGIN
  SELECT entity_type INTO d FROM public.settings_entities WHERE id = NEW.doctor_id;
  SELECT entity_type INTO c FROM public.settings_entities WHERE id = NEW.clinic_id;
  IF d IS DISTINCT FROM 'doctor' THEN
    RAISE EXCEPTION 'entity_affiliations.doctor_id must reference a doctor record';
  END IF;
  IF c IS DISTINCT FROM 'clinic' THEN
    RAISE EXCEPTION 'entity_affiliations.clinic_id must reference a clinic record';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_validate_entity_affiliation
  BEFORE INSERT OR UPDATE ON public.entity_affiliations
  FOR EACH ROW EXECUTE FUNCTION public.validate_entity_affiliation();

-- 5. Real link columns alongside the name columns -----------
ALTER TABLE public.patients
  ADD COLUMN IF NOT EXISTS clinic_id  uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS doctor_id  uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS lab_id     uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS company_id uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_patients_clinic_id  ON public.patients(clinic_id);
CREATE INDEX IF NOT EXISTS idx_patients_doctor_id  ON public.patients(doctor_id);
CREATE INDEX IF NOT EXISTS idx_patients_lab_id     ON public.patients(lab_id);
CREATE INDEX IF NOT EXISTS idx_patients_company_id ON public.patients(company_id);

ALTER TABLE public.case_requests
  ADD COLUMN IF NOT EXISTS clinic_id uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS doctor_id uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS lab_id    uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_case_requests_clinic_id ON public.case_requests(clinic_id);
CREATE INDEX IF NOT EXISTS idx_case_requests_doctor_id ON public.case_requests(doctor_id);

ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS doctor_entity_id uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_appointments_doctor_entity ON public.appointments(doctor_entity_id);

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS client_entity_id uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_invoices_client_entity ON public.invoices(client_entity_id);

-- F2: performing clinician is an entity record (login optional)
ALTER TABLE public.procedure_records
  ADD COLUMN IF NOT EXISTS performed_by_entity_id uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_procedure_records_performed_by ON public.procedure_records(performed_by_entity_id);
CREATE INDEX IF NOT EXISTS idx_procedure_records_unbilled
  ON public.procedure_records(patient_id) WHERE invoice_id IS NULL AND coalesce(is_deleted,false) = false;

-- Assignments carry a real entity id
ALTER TABLE public.user_assignments
  ADD COLUMN IF NOT EXISTS assignment_entity_id uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_user_assignments_entity ON public.user_assignments(assignment_entity_id);

CREATE OR REPLACE FUNCTION public.validate_user_assignment_entity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t text;
BEGIN
  IF NEW.assignment_entity_id IS NULL THEN RETURN NEW; END IF;
  SELECT entity_type INTO t FROM public.settings_entities WHERE id = NEW.assignment_entity_id;
  IF t IS NULL THEN
    RAISE EXCEPTION 'assignment_entity_id does not reference an existing record';
  END IF;
  IF NEW.assignment_type IN ('clinic','doctor','lab','company') AND t IS DISTINCT FROM NEW.assignment_type THEN
    RAISE EXCEPTION 'assignment type % cannot point at a % record', NEW.assignment_type, t;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_validate_user_assignment_entity
  BEFORE INSERT OR UPDATE ON public.user_assignments
  FOR EACH ROW EXECUTE FUNCTION public.validate_user_assignment_entity();

-- F1: stable service / invoice-line links -------------------
ALTER TABLE public.case_service_attachments
  ADD COLUMN IF NOT EXISTS case_request_item_id uuid REFERENCES public.case_request_items(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_csa_item ON public.case_service_attachments(case_request_item_id);

ALTER TABLE public.case_request_items
  ADD COLUMN IF NOT EXISTS linked_invoice_line_id text;
CREATE INDEX IF NOT EXISTS idx_cri_invoice_line ON public.case_request_items(linked_invoice_id, linked_invoice_line_id);

-- 6. Review queue + reversible backfill log -----------------
CREATE TABLE IF NOT EXISTS public.identity_review_queue (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  kind text NOT NULL,
  source_table text NOT NULL,
  source_id uuid NOT NULL,
  source_label text,
  field text NOT NULL,
  raw_value text,
  candidate_entity_id uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  resolved_entity_id uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL,
  resolved_by uuid,
  resolved_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_table, source_id, field)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.identity_review_queue TO authenticated;
GRANT ALL ON public.identity_review_queue TO service_role;
ALTER TABLE public.identity_review_queue ENABLE ROW LEVEL SECURITY;
CREATE POLICY "irq_admin_all" ON public.identity_review_queue
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER update_identity_review_queue_updated_at BEFORE UPDATE ON public.identity_review_queue
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE INDEX IF NOT EXISTS idx_irq_status ON public.identity_review_queue(status);

CREATE TABLE IF NOT EXISTS public.identity_backfill_log (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  run_id uuid NOT NULL,
  source_table text NOT NULL,
  source_id uuid NOT NULL,
  column_name text NOT NULL,
  old_value uuid,
  new_value uuid,
  matched_on text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.identity_backfill_log TO authenticated;
GRANT ALL ON public.identity_backfill_log TO service_role;
ALTER TABLE public.identity_backfill_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ibl_admin_read" ON public.identity_backfill_log
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE INDEX IF NOT EXISTS idx_ibl_run ON public.identity_backfill_log(run_id);

-- 7. Access control: ID-first with a switchable name fallback
CREATE OR REPLACE FUNCTION public.identity_name_fallback_enabled()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT lower(btrim(value::text, '"')) <> 'false'
       FROM public.app_settings WHERE key = 'identity_name_fallback' LIMIT 1),
    true)
$$;

CREATE OR REPLACE FUNCTION public.can_access_patient(_user_id uuid, _patient_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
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
          -- ID branch (canonical)
          (ua.assignment_entity_id IS NOT NULL AND (
               (ua.assignment_type = 'clinic'  AND ua.assignment_entity_id = p.clinic_id)
            OR (ua.assignment_type = 'lab'     AND ua.assignment_entity_id = p.lab_id)
            OR (ua.assignment_type = 'company' AND ua.assignment_entity_id = p.company_id)
            OR (ua.assignment_type = 'doctor'  AND ua.assignment_entity_id = p.doctor_id)
          ))
          OR (ua.assignment_type = 'patient' AND ua.assignment_value = p.id::text)
          -- NAME FALLBACK (transitional; disable via app_settings.identity_name_fallback = false)
          OR (public.identity_name_fallback_enabled() AND (
               (ua.assignment_type = 'clinic'  AND ua.assignment_value = p.clinic_name)
            OR (ua.assignment_type = 'lab'     AND ua.assignment_value = p.lab_name)
            OR (ua.assignment_type = 'company' AND ua.assignment_value = p.company_name)
            OR (ua.assignment_type = 'doctor'  AND ua.assignment_value = p.doctor_name)
          ))
        )
      )
    )
  )
$$;

-- 8. Admin-only access snapshot (for the before/after diff) --
CREATE OR REPLACE FUNCTION public.access_snapshot()
RETURNS TABLE(user_id uuid, user_label text, role text, patient_id uuid, patient_label text, granted boolean, reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin only';
  END IF;
  RETURN QUERY
  SELECT u.user_id,
         coalesce(pr.display_name, u.user_id::text) AS user_label,
         coalesce(r.role, 'none') AS role,
         p.id AS patient_id,
         coalesce(p.patient_name, p.id::text) AS patient_label,
         public.can_access_patient(u.user_id, p.id) AS granted,
         CASE
           WHEN public.has_role(u.user_id, 'admin') THEN 'admin'
           WHEN p.user_id = u.user_id OR p.primary_user_id = u.user_id OR p.secondary_user_id = u.user_id THEN 'owner'
           WHEN EXISTS (SELECT 1 FROM user_assignments ua WHERE ua.user_id = u.user_id
                         AND (ua.expires_at IS NULL OR ua.expires_at > now())
                         AND ua.assignment_entity_id IS NOT NULL
                         AND ((ua.assignment_type='clinic'  AND ua.assignment_entity_id = p.clinic_id)
                           OR (ua.assignment_type='lab'     AND ua.assignment_entity_id = p.lab_id)
                           OR (ua.assignment_type='company' AND ua.assignment_entity_id = p.company_id)
                           OR (ua.assignment_type='doctor'  AND ua.assignment_entity_id = p.doctor_id))) THEN 'assignment_id'
           WHEN EXISTS (SELECT 1 FROM user_assignments ua WHERE ua.user_id = u.user_id
                         AND (ua.expires_at IS NULL OR ua.expires_at > now())
                         AND ((ua.assignment_type='clinic'  AND ua.assignment_value = p.clinic_name)
                           OR (ua.assignment_type='lab'     AND ua.assignment_value = p.lab_name)
                           OR (ua.assignment_type='company' AND ua.assignment_value = p.company_name)
                           OR (ua.assignment_type='doctor'  AND ua.assignment_value = p.doctor_name)
                           OR (ua.assignment_type='patient' AND ua.assignment_value = p.id::text))) THEN 'assignment_name'
           ELSE 'none'
         END AS reason
  FROM (SELECT DISTINCT ur.user_id FROM user_roles ur) u
  LEFT JOIN profiles pr ON pr.user_id = u.user_id
  LEFT JOIN user_roles r ON r.user_id = u.user_id
  CROSS JOIN patients p
  ORDER BY 2, 5;
END $$;
REVOKE ALL ON FUNCTION public.access_snapshot() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.access_snapshot() TO authenticated;

-- 9. Identity match candidates (read-only helper for backfill)
CREATE OR REPLACE FUNCTION public.identity_match_candidates(_kind text, _raw text)
RETURNS TABLE(entity_id uuid, entity_name text, entity_type text, city text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT se.id, se.entity_name, se.entity_type, se.city
  FROM public.settings_entities se
  WHERE coalesce(se.is_deleted,false) = false
    AND se.entity_type = _kind
    AND public.norm_entity_name(se.entity_name) = public.norm_entity_name(_raw)
$$;
REVOKE ALL ON FUNCTION public.identity_match_candidates(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.identity_match_candidates(text, text) TO authenticated;