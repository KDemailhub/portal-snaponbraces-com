-- B-3a: classify why a supplied entity id was rejected (audit only; never grants)
CREATE OR REPLACE FUNCTION public.classify_rejected_entity_id(_kind text, _id uuid, _clinic uuid DEFAULT NULL)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM settings_entities se WHERE se.id=_id AND se.entity_type=_kind AND coalesce(se.is_deleted,false)=false) THEN
    RETURN 'invalid_id';
  END IF;
  IF _kind='doctor' AND _clinic IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM entity_affiliations ea WHERE ea.doctor_id=_id AND ea.clinic_id=_clinic
         AND (ea.ended_on IS NULL OR ea.ended_on > current_date)) THEN
    RETURN 'unaffiliated_id';
  END IF;
  RETURN 'unauthorized_id';
END $$;
REVOKE ALL ON FUNCTION public.classify_rejected_entity_id(text,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.classify_rejected_entity_id(text,uuid,uuid) TO authenticated;

-- Queue a rejected supplied id under its own field (<kind>_id) so it never overwrites the name-based entry.
CREATE OR REPLACE FUNCTION public.queue_rejected_entity_id(_kind text, _table text, _id uuid, _label text, _supplied uuid, _clinic uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO identity_review_queue (kind, source_table, source_id, source_label, field, raw_value, reason)
  VALUES (_kind, _table, _id, _label, _kind || '_id', _supplied::text, classify_rejected_entity_id(_kind, _supplied, _clinic))
  ON CONFLICT (source_table, source_id, field) DO UPDATE
    SET raw_value = excluded.raw_value, reason = excluded.reason, source_label = excluded.source_label,
        status = 'open', updated_at = now();
END $$;
REVOKE ALL ON FUNCTION public.queue_rejected_entity_id(text,text,uuid,text,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.queue_rejected_entity_id(text,text,uuid,text,uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_case_request_identity_links()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE _label text := coalesce(NEW.patient_name, NEW.id::text);
        _company text := NEW.dynamic_data->>'company_name';
        _ins boolean := TG_OP='INSERT';
        _sup uuid;
BEGIN
  IF _ins OR NEW.clinic_id IS DISTINCT FROM OLD.clinic_id OR NEW.clinic_name IS DISTINCT FROM OLD.clinic_name THEN
    _sup := NEW.clinic_id;
    IF _sup IS NOT NULL THEN
      NEW.clinic_id := validate_caller_entity_id('clinic', _sup);
      IF NEW.clinic_id IS NULL THEN PERFORM queue_rejected_entity_id('clinic','case_requests',NEW.id,_label,_sup); END IF;
    END IF;
    IF NEW.clinic_id IS NULL THEN NEW.clinic_id := resolve_caller_entity_id('clinic', NEW.clinic_name); END IF;
    IF NEW.clinic_id IS NULL THEN PERFORM queue_identity_review('clinic','case_requests',NEW.id,_label,'clinic_name',NEW.clinic_name); END IF;
  END IF;

  IF _ins OR NEW.doctor_id IS DISTINCT FROM OLD.doctor_id OR NEW.doctor_name IS DISTINCT FROM OLD.doctor_name
         OR NEW.clinic_id IS DISTINCT FROM OLD.clinic_id THEN
    _sup := NEW.doctor_id;
    IF _sup IS NOT NULL THEN
      NEW.doctor_id := validate_caller_entity_id('doctor', _sup, NEW.clinic_id);
      IF NEW.doctor_id IS NULL THEN PERFORM queue_rejected_entity_id('doctor','case_requests',NEW.id,_label,_sup,NEW.clinic_id); END IF;
    END IF;
    IF NEW.doctor_id IS NULL THEN NEW.doctor_id := resolve_caller_entity_id('doctor', NEW.doctor_name, NEW.clinic_id); END IF;
    IF NEW.doctor_id IS NULL THEN PERFORM queue_identity_review('doctor','case_requests',NEW.id,_label,'doctor_name',NEW.doctor_name); END IF;
  END IF;

  IF _ins OR NEW.lab_id IS DISTINCT FROM OLD.lab_id OR NEW.lab_name IS DISTINCT FROM OLD.lab_name THEN
    _sup := NEW.lab_id;
    IF _sup IS NOT NULL THEN
      NEW.lab_id := validate_caller_entity_id('lab', _sup);
      IF NEW.lab_id IS NULL THEN PERFORM queue_rejected_entity_id('lab','case_requests',NEW.id,_label,_sup); END IF;
    END IF;
    IF NEW.lab_id IS NULL THEN NEW.lab_id := resolve_caller_entity_id('lab', NEW.lab_name); END IF;
    IF NEW.lab_id IS NULL THEN PERFORM queue_identity_review('lab','case_requests',NEW.id,_label,'lab_name',NEW.lab_name); END IF;
  END IF;

  IF _ins OR NEW.company_id IS DISTINCT FROM OLD.company_id
         OR (NEW.dynamic_data->>'company_name') IS DISTINCT FROM (OLD.dynamic_data->>'company_name') THEN
    _sup := NEW.company_id;
    IF _sup IS NOT NULL THEN
      NEW.company_id := validate_caller_entity_id('company', _sup);
      IF NEW.company_id IS NULL THEN PERFORM queue_rejected_entity_id('company','case_requests',NEW.id,_label,_sup); END IF;
    END IF;
    IF NEW.company_id IS NULL THEN NEW.company_id := resolve_caller_entity_id('company', _company); END IF;
    IF NEW.company_id IS NULL THEN PERFORM queue_identity_review('company','case_requests',NEW.id,_label,'company_name',_company); END IF;
  END IF;
  RETURN NEW;
END $$;

-- B-3b: conversion gate. Fires only on the NULL -> set transition of converted_at,
-- so the six already-converted rows are never re-evaluated.
CREATE OR REPLACE FUNCTION public.case_requests_require_clinic_on_convert()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.converted_at IS NULL AND NEW.converted_at IS NOT NULL AND NEW.clinic_id IS NULL THEN
    RAISE EXCEPTION 'missing_clinic_id: resolve the clinic for this case request before converting it'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_case_requests_require_clinic_on_convert ON public.case_requests;
CREATE TRIGGER trg_case_requests_require_clinic_on_convert
  BEFORE UPDATE OF converted_at ON public.case_requests
  FOR EACH ROW EXECUTE FUNCTION public.case_requests_require_clinic_on_convert();