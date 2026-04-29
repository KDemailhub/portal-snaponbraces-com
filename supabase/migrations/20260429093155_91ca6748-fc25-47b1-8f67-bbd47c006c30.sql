
-- ============================================================
-- 1. SCHEMA EXTENSIONS (additive, non-breaking)
-- ============================================================
ALTER TABLE public.clinical_findings
  ADD COLUMN IF NOT EXISTS scope_kind text NOT NULL DEFAULT 'tooth',
  ADD COLUMN IF NOT EXISTS scope_tokens jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.procedure_records
  ADD COLUMN IF NOT EXISTS linked_finding_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS scope_kind text NOT NULL DEFAULT 'tooth',
  ADD COLUMN IF NOT EXISTS scope_tokens jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.patient_consents
  ADD COLUMN IF NOT EXISTS finding_ids jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_procedure_records_linked_findings
  ON public.procedure_records USING gin (linked_finding_ids);
CREATE INDEX IF NOT EXISTS idx_patient_consents_finding_ids
  ON public.patient_consents USING gin (finding_ids);

-- ============================================================
-- 2. PATIENT NOTES LEDGER
-- ============================================================
CREATE TABLE IF NOT EXISTS public.patient_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  author_id uuid,
  source text NOT NULL DEFAULT 'manual',
  source_ref_id uuid,
  body text NOT NULL,
  tags jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_edited boolean NOT NULL DEFAULT false,
  is_deleted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_patient_notes_patient ON public.patient_notes (patient_id, created_at DESC) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_patient_notes_source_ref ON public.patient_notes (source, source_ref_id);

ALTER TABLE public.patient_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Read patient_notes" ON public.patient_notes;
CREATE POLICY "Read patient_notes" ON public.patient_notes
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.can_access_patient(auth.uid(), patient_id));

DROP POLICY IF EXISTS "Insert patient_notes" ON public.patient_notes;
CREATE POLICY "Insert patient_notes" ON public.patient_notes
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role(auth.uid(),'admin')
    OR (public.can_access_patient(auth.uid(), patient_id) AND (author_id IS NULL OR author_id = auth.uid()))
  );

DROP POLICY IF EXISTS "Update patient_notes" ON public.patient_notes;
CREATE POLICY "Update patient_notes" ON public.patient_notes
  FOR UPDATE TO authenticated
  USING (
    public.has_role(auth.uid(),'admin')
    OR (author_id = auth.uid() AND public.can_access_patient(auth.uid(), patient_id))
  );

DROP POLICY IF EXISTS "Delete patient_notes" ON public.patient_notes;
CREATE POLICY "Delete patient_notes" ON public.patient_notes
  FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(),'admin'));

CREATE OR REPLACE FUNCTION public.tg_patient_notes_audit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := now();
    IF OLD.body IS DISTINCT FROM NEW.body THEN
      NEW.is_edited := true;
      INSERT INTO public.edit_history(entity_type, entity_id, field_name, old_value, new_value, edited_by)
      VALUES ('patient_note', NEW.id, 'body', OLD.body, NEW.body, COALESCE(auth.uid(), NEW.author_id));
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_patient_notes_audit ON public.patient_notes;
CREATE TRIGGER trg_patient_notes_audit
  BEFORE UPDATE ON public.patient_notes
  FOR EACH ROW EXECUTE FUNCTION public.tg_patient_notes_audit();

-- ============================================================
-- 3. AUTO-FEED TRIGGERS
-- ============================================================
CREATE OR REPLACE FUNCTION public.tg_finding_to_note()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _codes text[];
  _keywords text[];
  _body text;
BEGIN
  SELECT array_agg(DISTINCT v) INTO _codes
  FROM (
    SELECT CASE
      WHEN jsonb_typeof(elem) = 'string' THEN elem #>> '{}'
      WHEN jsonb_typeof(elem) = 'object' THEN elem->>'code'
      ELSE NULL
    END AS v
    FROM jsonb_array_elements(COALESCE(NEW.icd10_codes,'[]'::jsonb)) AS elem
  ) s WHERE v IS NOT NULL;

  IF _codes IS NOT NULL THEN
    SELECT array_agg(DISTINCT cc.subcategory) INTO _keywords
    FROM public.clinical_codes cc
    WHERE cc.code = ANY(_codes) AND cc.subcategory IS NOT NULL;
  END IF;

  _body := COALESCE(NULLIF(trim(NEW.finding_description), ''), 'Finding recorded')
        || CASE WHEN array_length(_codes,1) > 0 THEN ' [' || array_to_string(_codes, ', ') || ']' ELSE '' END;

  INSERT INTO public.patient_notes (patient_id, author_id, source, source_ref_id, body, tags)
  VALUES (
    NEW.patient_id,
    COALESCE(NEW.created_by, NEW.provider_id),
    'finding',
    NEW.id,
    _body,
    jsonb_build_object(
      'teeth', to_jsonb(COALESCE(NEW.tooth_numbers, ARRAY[]::text[])),
      'codes', to_jsonb(COALESCE(_codes, ARRAY[]::text[])),
      'keywords', to_jsonb(COALESCE(_keywords, ARRAY[]::text[])),
      'severity', NEW.severity,
      'scope_kind', NEW.scope_kind,
      'scope_tokens', NEW.scope_tokens
    )
  );
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_finding_to_note ON public.clinical_findings;
CREATE TRIGGER trg_finding_to_note
  AFTER INSERT ON public.clinical_findings
  FOR EACH ROW EXECUTE FUNCTION public.tg_finding_to_note();

CREATE OR REPLACE FUNCTION public.tg_procedure_to_note()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _body text;
  _status_changed boolean := false;
  _notes_changed boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    _body := 'Procedure planned: ' || NEW.procedure_name
          || COALESCE(' — ' || NULLIF(NEW.notes, ''), '');
    INSERT INTO public.patient_notes (patient_id, author_id, source, source_ref_id, body, tags)
    VALUES (
      NEW.patient_id, COALESCE(NEW.provider_id, auth.uid()),
      'procedure', NEW.id, _body,
      jsonb_build_object(
        'teeth', to_jsonb(COALESCE(NEW.tooth_numbers, ARRAY[]::text[])),
        'procedure', NEW.procedure_name,
        'status', NEW.status,
        'scope_kind', NEW.scope_kind,
        'scope_tokens', NEW.scope_tokens,
        'finding_ids', NEW.linked_finding_ids
      )
    );
    RETURN NEW;
  END IF;

  _status_changed := COALESCE(NEW.status,'') IS DISTINCT FROM COALESCE(OLD.status,'');
  _notes_changed  := COALESCE(NEW.notes,'')  IS DISTINCT FROM COALESCE(OLD.notes,'');

  IF _status_changed THEN
    INSERT INTO public.patient_notes (patient_id, author_id, source, source_ref_id, body, tags)
    VALUES (
      NEW.patient_id, COALESCE(auth.uid(), NEW.provider_id),
      'procedure', NEW.id,
      'Procedure ' || OLD.status || ' → ' || NEW.status || ': ' || NEW.procedure_name
        || COALESCE(' — ' || NULLIF(NEW.notes, ''), ''),
      jsonb_build_object(
        'teeth', to_jsonb(COALESCE(NEW.tooth_numbers, ARRAY[]::text[])),
        'procedure', NEW.procedure_name,
        'status', NEW.status,
        'transition', OLD.status || '→' || NEW.status
      )
    );
  ELSIF _notes_changed AND COALESCE(NEW.notes,'') <> '' THEN
    INSERT INTO public.patient_notes (patient_id, author_id, source, source_ref_id, body, tags)
    VALUES (
      NEW.patient_id, COALESCE(auth.uid(), NEW.provider_id),
      'procedure', NEW.id,
      'Procedure note (' || NEW.procedure_name || '): ' || NEW.notes,
      jsonb_build_object('procedure', NEW.procedure_name)
    );
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_procedure_to_note ON public.procedure_records;
CREATE TRIGGER trg_procedure_to_note
  AFTER INSERT OR UPDATE ON public.procedure_records
  FOR EACH ROW EXECUTE FUNCTION public.tg_procedure_to_note();

CREATE OR REPLACE FUNCTION public.tg_consent_to_note()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _name text;
BEGIN
  IF (TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'signed')
     OR (TG_OP = 'INSERT' AND NEW.status = 'signed') THEN
    SELECT name INTO _name FROM public.consent_templates WHERE id = NEW.template_id;
    INSERT INTO public.patient_notes (patient_id, author_id, source, source_ref_id, body, tags)
    VALUES (
      NEW.patient_id, auth.uid(),
      'consent', NEW.id,
      'Consent signed: ' || COALESCE(_name, 'consent form'),
      jsonb_build_object('finding_ids', NEW.finding_ids, 'template_id', NEW.template_id)
    );
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_consent_to_note ON public.patient_consents;
CREATE TRIGGER trg_consent_to_note
  AFTER INSERT OR UPDATE OF status ON public.patient_consents
  FOR EACH ROW EXECUTE FUNCTION public.tg_consent_to_note();

CREATE OR REPLACE FUNCTION public.tg_invoice_to_note()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _body text;
BEGIN
  IF NEW.patient_id IS NULL THEN RETURN NEW; END IF;

  IF TG_OP = 'INSERT' AND COALESCE(NEW.status,'draft') <> 'draft' THEN
    _body := 'Invoice ' || COALESCE(NEW.invoice_number, NEW.display_id, NEW.id::text)
          || ' — ₹' || COALESCE(NEW.amount_usd, 0)::text;
    INSERT INTO public.patient_notes(patient_id, author_id, source, source_ref_id, body, tags)
    VALUES (NEW.patient_id, auth.uid(), 'invoice', NEW.id, _body,
            jsonb_build_object('amount', NEW.amount_usd, 'status', NEW.status));
  ELSIF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'paid' THEN
    _body := 'Receipt — invoice ' || COALESCE(NEW.invoice_number, NEW.display_id, NEW.id::text)
          || ' marked PAID (₹' || COALESCE(NEW.amount_usd, 0)::text || ')';
    INSERT INTO public.patient_notes(patient_id, author_id, source, source_ref_id, body, tags)
    VALUES (NEW.patient_id, auth.uid(), 'receipt', NEW.id, _body,
            jsonb_build_object('amount', NEW.amount_usd, 'status', NEW.status));
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_invoice_to_note ON public.invoices;
CREATE TRIGGER trg_invoice_to_note
  AFTER INSERT OR UPDATE OF status ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.tg_invoice_to_note();

-- Auto-mark procedures billed when invoice items reference them
-- invoices.items is jsonb array; each line may carry procedure_id (uuid string)
CREATE OR REPLACE FUNCTION public.tg_invoice_mark_procedures_billed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _ids uuid[];
BEGIN
  IF NEW.items IS NULL OR jsonb_typeof(NEW.items) <> 'array' THEN RETURN NEW; END IF;

  SELECT array_agg(DISTINCT (item->>'procedure_id')::uuid) INTO _ids
  FROM jsonb_array_elements(NEW.items) AS item
  WHERE item ? 'procedure_id'
    AND COALESCE(item->>'procedure_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  IF _ids IS NOT NULL AND array_length(_ids,1) > 0 THEN
    UPDATE public.procedure_records
       SET invoice_id = NEW.id,
           billing_status = 'billed'
     WHERE id = ANY(_ids) AND COALESCE(is_deleted,false) = false;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_invoice_mark_procedures_billed ON public.invoices;
CREATE TRIGGER trg_invoice_mark_procedures_billed
  AFTER INSERT OR UPDATE OF items ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.tg_invoice_mark_procedures_billed();

-- ============================================================
-- 4. SETTINGS_ENTITIES — let staff read; backfill from patients
-- ============================================================
DROP POLICY IF EXISTS "Authenticated can read entities" ON public.settings_entities;
CREATE POLICY "Authenticated can read entities" ON public.settings_entities
  FOR SELECT TO authenticated USING (true);

INSERT INTO public.settings_entities (entity_name, entity_type)
SELECT DISTINCT trim(doctor_name), 'doctor'
  FROM public.patients
 WHERE doctor_name IS NOT NULL AND length(trim(doctor_name)) > 0
   AND NOT EXISTS (
     SELECT 1 FROM public.settings_entities se
     WHERE se.entity_type='doctor' AND lower(se.entity_name)=lower(trim(public.patients.doctor_name))
   );

INSERT INTO public.settings_entities (entity_name, entity_type)
SELECT DISTINCT trim(clinic_name), 'clinic'
  FROM public.patients
 WHERE clinic_name IS NOT NULL AND length(trim(clinic_name)) > 0
   AND NOT EXISTS (
     SELECT 1 FROM public.settings_entities se
     WHERE se.entity_type='clinic' AND lower(se.entity_name)=lower(trim(public.patients.clinic_name))
   );

INSERT INTO public.settings_entities (entity_name, entity_type)
SELECT DISTINCT trim(lab_name), 'lab'
  FROM public.patients
 WHERE lab_name IS NOT NULL AND length(trim(lab_name)) > 0
   AND NOT EXISTS (
     SELECT 1 FROM public.settings_entities se
     WHERE se.entity_type='lab' AND lower(se.entity_name)=lower(trim(public.patients.lab_name))
   );

INSERT INTO public.settings_entities (entity_name, entity_type)
SELECT DISTINCT trim(company_name), 'company'
  FROM public.patients
 WHERE company_name IS NOT NULL AND length(trim(company_name)) > 0
   AND NOT EXISTS (
     SELECT 1 FROM public.settings_entities se
     WHERE se.entity_type='company' AND lower(se.entity_name)=lower(trim(public.patients.company_name))
   );

REVOKE ALL ON FUNCTION public.tg_patient_notes_audit() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.tg_finding_to_note() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.tg_procedure_to_note() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.tg_consent_to_note() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.tg_invoice_to_note() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.tg_invoice_mark_procedures_billed() FROM PUBLIC, anon;
