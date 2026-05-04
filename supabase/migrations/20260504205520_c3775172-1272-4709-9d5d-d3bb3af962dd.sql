-- Keep only one canonical trigger per auto-ledger source.
-- The old `trg_*` and newer `tg_*` triggers both existed for some tables,
-- causing duplicate patient_notes writes and rolling back the source record.
DROP TRIGGER IF EXISTS trg_finding_to_note ON public.clinical_findings;
DROP TRIGGER IF EXISTS trg_consent_to_note ON public.patient_consents;
DROP TRIGGER IF EXISTS trg_invoice_to_note ON public.invoices;
DROP TRIGGER IF EXISTS trg_procedure_to_note ON public.procedure_records;

-- Make the finding ledger trigger defensive: a duplicate note must never cancel
-- the actual clinical finding save.
CREATE OR REPLACE FUNCTION public.tg_finding_to_note()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
  ) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS tg_finding_to_note ON public.clinical_findings;
CREATE TRIGGER tg_finding_to_note
  AFTER INSERT OR UPDATE OF status, finding_description, severity, icd10_codes, tooth_numbers
  ON public.clinical_findings
  FOR EACH ROW EXECUTE FUNCTION public.tg_finding_to_note();

-- Same protection for procedure ledger updates, including voice-completion.
CREATE OR REPLACE FUNCTION public.tg_procedure_to_note()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
    ) ON CONFLICT DO NOTHING;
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
    ) ON CONFLICT DO NOTHING;
  ELSIF _notes_changed AND COALESCE(NEW.notes,'') <> '' THEN
    INSERT INTO public.patient_notes (patient_id, author_id, source, source_ref_id, body, tags)
    VALUES (
      NEW.patient_id, COALESCE(auth.uid(), NEW.provider_id),
      'procedure', NEW.id,
      'Procedure note (' || NEW.procedure_name || '): ' || NEW.notes,
      jsonb_build_object('procedure', NEW.procedure_name)
    ) ON CONFLICT DO NOTHING;
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS tg_procedure_to_note ON public.procedure_records;
CREATE TRIGGER tg_procedure_to_note
  AFTER INSERT OR UPDATE OF status, notes
  ON public.procedure_records
  FOR EACH ROW EXECUTE FUNCTION public.tg_procedure_to_note();