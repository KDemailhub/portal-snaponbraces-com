-- A1. Aligner team columns
ALTER TABLE public.aligner_treatments
  ADD COLUMN IF NOT EXISTS primary_doctor_id uuid,
  ADD COLUMN IF NOT EXISTS secondary_user_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS assigned_designer_id uuid,
  ADD COLUMN IF NOT EXISTS recipient_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS notify_patient boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notify_doctor boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_aligner_treatments_primary_doctor
  ON public.aligner_treatments(primary_doctor_id) WHERE primary_doctor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_aligner_treatments_designer
  ON public.aligner_treatments(assigned_designer_id) WHERE assigned_designer_id IS NOT NULL;

-- A4. Per-assignee alert routing
ALTER TABLE public.agent_alerts
  ADD COLUMN IF NOT EXISTS assignee_user_id uuid;

CREATE INDEX IF NOT EXISTS idx_agent_alerts_assignee
  ON public.agent_alerts(assignee_user_id, status) WHERE assignee_user_id IS NOT NULL;

-- B5. Trigram indexes for hub search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_patients_name_trgm
  ON public.patients USING gin (patient_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_patients_phone_trgm
  ON public.patients USING gin (contact_phone gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_patients_label_trgm
  ON public.patients USING gin (patient_id_label gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_invoices_number_trgm
  ON public.invoices USING gin (invoice_number gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_invoices_display_trgm
  ON public.invoices USING gin (display_id gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_invoices_patient_trgm
  ON public.invoices USING gin (patient_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_case_requests_patient_trgm
  ON public.case_requests USING gin (patient_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_case_requests_display_trgm
  ON public.case_requests USING gin (display_id gin_trgm_ops);

-- B5. Single-RPC hub search across the app, RLS-respecting (SECURITY INVOKER).
CREATE OR REPLACE FUNCTION public.hub_search(_q text, _limit integer DEFAULT 5)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  q text := lower(coalesce(_q, ''));
  pat jsonb;
  inv jsonb;
  cas jsonb;
  cn  jsonb;
  alt jsonb;
BEGIN
  IF length(q) < 2 THEN
    RETURN jsonb_build_object(
      'patients', '[]'::jsonb,
      'invoices', '[]'::jsonb,
      'cases', '[]'::jsonb,
      'notes', '[]'::jsonb,
      'aligners', '[]'::jsonb
    );
  END IF;

  SELECT coalesce(jsonb_agg(row_to_json(p)), '[]'::jsonb) INTO pat
  FROM (
    SELECT id, patient_name, patient_id_label, contact_phone, clinic_name, doctor_name
    FROM public.patients
    WHERE archived_at IS NULL
      AND (
        lower(patient_name) LIKE '%' || q || '%'
        OR lower(coalesce(patient_id_label,'')) LIKE '%' || q || '%'
        OR lower(coalesce(contact_phone,'')) LIKE '%' || q || '%'
      )
    ORDER BY updated_at DESC
    LIMIT _limit
  ) p;

  SELECT coalesce(jsonb_agg(row_to_json(i)), '[]'::jsonb) INTO inv
  FROM (
    SELECT id, invoice_number, display_id, patient_name, patient_id, amount_usd, status, balance_due
    FROM public.invoices
    WHERE coalesce(is_deleted,false) = false
      AND (
        lower(coalesce(invoice_number,'')) LIKE '%' || q || '%'
        OR lower(coalesce(display_id,'')) LIKE '%' || q || '%'
        OR lower(patient_name) LIKE '%' || q || '%'
      )
    ORDER BY created_at DESC
    LIMIT _limit
  ) i;

  SELECT coalesce(jsonb_agg(row_to_json(c)), '[]'::jsonb) INTO cas
  FROM (
    SELECT id, display_id, patient_name, request_type, status
    FROM public.case_requests
    WHERE coalesce(is_deleted,false) = false
      AND (
        lower(patient_name) LIKE '%' || q || '%'
        OR lower(coalesce(display_id,'')) LIKE '%' || q || '%'
      )
    ORDER BY created_at DESC
    LIMIT _limit
  ) c;

  SELECT coalesce(jsonb_agg(row_to_json(n)), '[]'::jsonb) INTO cn
  FROM (
    SELECT cn.id, cn.patient_id, cn.note_type, cn.created_at, p.patient_name
    FROM public.clinical_notes cn
    JOIN public.patients p ON p.id = cn.patient_id
    WHERE coalesce(cn.is_deleted,false) = false
      AND (
        lower(coalesce(cn.subjective,'')) LIKE '%' || q || '%'
        OR lower(coalesce(cn.assessment,'')) LIKE '%' || q || '%'
        OR lower(p.patient_name) LIKE '%' || q || '%'
      )
    ORDER BY cn.created_at DESC
    LIMIT _limit
  ) n;

  SELECT coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO alt
  FROM (
    SELECT t.id, t.patient_id, p.patient_name, t.arch, t.current_aligner_number, t.total_aligners, t.status
    FROM public.aligner_treatments t
    JOIN public.patients p ON p.id = t.patient_id
    WHERE lower(p.patient_name) LIKE '%' || q || '%'
    ORDER BY t.updated_at DESC
    LIMIT _limit
  ) t;

  RETURN jsonb_build_object(
    'patients', pat,
    'invoices', inv,
    'cases', cas,
    'notes', cn,
    'aligners', alt
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.hub_search(text, integer) TO authenticated;

-- D. Edit-history audit trigger for aligner re-tagging
CREATE OR REPLACE FUNCTION public.tg_aligner_team_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.primary_doctor_id IS DISTINCT FROM OLD.primary_doctor_id THEN
    INSERT INTO public.edit_history(entity_type, entity_id, field_name, old_value, new_value, edited_by)
    VALUES ('aligner_treatment', NEW.id, 'primary_doctor_id',
      OLD.primary_doctor_id::text, NEW.primary_doctor_id::text, coalesce(auth.uid(), NEW.created_by));
  END IF;
  IF NEW.assigned_designer_id IS DISTINCT FROM OLD.assigned_designer_id THEN
    INSERT INTO public.edit_history(entity_type, entity_id, field_name, old_value, new_value, edited_by)
    VALUES ('aligner_treatment', NEW.id, 'assigned_designer_id',
      OLD.assigned_designer_id::text, NEW.assigned_designer_id::text, coalesce(auth.uid(), NEW.created_by));
  END IF;
  IF NEW.secondary_user_ids::text IS DISTINCT FROM OLD.secondary_user_ids::text THEN
    INSERT INTO public.edit_history(entity_type, entity_id, field_name, old_value, new_value, edited_by)
    VALUES ('aligner_treatment', NEW.id, 'secondary_user_ids',
      OLD.secondary_user_ids::text, NEW.secondary_user_ids::text, coalesce(auth.uid(), NEW.created_by));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS aligner_team_audit ON public.aligner_treatments;
CREATE TRIGGER aligner_team_audit
  AFTER UPDATE ON public.aligner_treatments
  FOR EACH ROW EXECUTE FUNCTION public.tg_aligner_team_audit();