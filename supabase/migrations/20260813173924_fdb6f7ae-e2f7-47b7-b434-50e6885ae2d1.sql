-- Resolve exactly-one match, else NULL
CREATE OR REPLACE FUNCTION public.resolve_entity_id(_kind text, _raw text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid; _n int;
BEGIN
  IF public.norm_entity_name(_raw) IS NULL THEN RETURN NULL; END IF;
  SELECT count(*), min(se.id) INTO _n, _id
  FROM public.settings_entities se
  WHERE coalesce(se.is_deleted,false) = false
    AND se.entity_type = _kind
    AND public.norm_entity_name(se.entity_name) = public.norm_entity_name(_raw);
  IF _n = 1 THEN RETURN _id; END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.queue_identity_review(
  _kind text, _table text, _id uuid, _label text, _field text, _raw text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _n int;
BEGIN
  IF public.norm_entity_name(_raw) IS NULL THEN RETURN; END IF;
  SELECT count(*) INTO _n FROM public.settings_entities se
   WHERE coalesce(se.is_deleted,false) = false AND se.entity_type = _kind
     AND public.norm_entity_name(se.entity_name) = public.norm_entity_name(_raw);
  INSERT INTO public.identity_review_queue (kind, source_table, source_id, source_label, field, raw_value, reason)
  VALUES (_kind, _table, _id, _label, _field, _raw, CASE WHEN _n > 1 THEN 'ambiguous_match' ELSE 'no_match' END)
  ON CONFLICT (source_table, source_id, field) DO UPDATE
    SET raw_value = excluded.raw_value,
        reason = excluded.reason,
        source_label = excluded.source_label,
        status = CASE WHEN public.identity_review_queue.raw_value IS DISTINCT FROM excluded.raw_value
                      THEN 'open' ELSE public.identity_review_queue.status END,
        updated_at = now();
END $$;

-- patients ------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_patient_identity_links()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.clinic_name IS DISTINCT FROM OLD.clinic_name THEN
    NEW.clinic_id := public.resolve_entity_id('clinic', NEW.clinic_name);
  END IF;
  IF TG_OP = 'INSERT' OR NEW.doctor_name IS DISTINCT FROM OLD.doctor_name THEN
    NEW.doctor_id := public.resolve_entity_id('doctor', NEW.doctor_name);
  END IF;
  IF TG_OP = 'INSERT' OR NEW.lab_name IS DISTINCT FROM OLD.lab_name THEN
    NEW.lab_id := public.resolve_entity_id('lab', NEW.lab_name);
  END IF;
  IF TG_OP = 'INSERT' OR NEW.company_name IS DISTINCT FROM OLD.company_name THEN
    NEW.company_id := public.resolve_entity_id('company', NEW.company_name);
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.audit_patient_identity_links()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.clinic_id IS NULL THEN
    PERFORM public.queue_identity_review('clinic','patients',NEW.id,NEW.patient_name,'clinic_id',NEW.clinic_name);
  ELSE DELETE FROM public.identity_review_queue WHERE source_table='patients' AND source_id=NEW.id AND field='clinic_id'; END IF;
  IF NEW.doctor_id IS NULL THEN
    PERFORM public.queue_identity_review('doctor','patients',NEW.id,NEW.patient_name,'doctor_id',NEW.doctor_name);
  ELSE DELETE FROM public.identity_review_queue WHERE source_table='patients' AND source_id=NEW.id AND field='doctor_id'; END IF;
  IF NEW.lab_id IS NULL THEN
    PERFORM public.queue_identity_review('lab','patients',NEW.id,NEW.patient_name,'lab_id',NEW.lab_name);
  ELSE DELETE FROM public.identity_review_queue WHERE source_table='patients' AND source_id=NEW.id AND field='lab_id'; END IF;
  IF NEW.company_id IS NULL THEN
    PERFORM public.queue_identity_review('company','patients',NEW.id,NEW.patient_name,'company_id',NEW.company_name);
  ELSE DELETE FROM public.identity_review_queue WHERE source_table='patients' AND source_id=NEW.id AND field='company_id'; END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_sync_patient_identity ON public.patients;
CREATE TRIGGER trg_sync_patient_identity
  BEFORE INSERT OR UPDATE OF clinic_name, doctor_name, lab_name, company_name ON public.patients
  FOR EACH ROW EXECUTE FUNCTION public.sync_patient_identity_links();

DROP TRIGGER IF EXISTS trg_audit_patient_identity ON public.patients;
CREATE TRIGGER trg_audit_patient_identity
  AFTER INSERT OR UPDATE OF clinic_name, doctor_name, lab_name, company_name, clinic_id, doctor_id, lab_id, company_id ON public.patients
  FOR EACH ROW EXECUTE FUNCTION public.audit_patient_identity_links();

-- case_requests -------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_case_request_identity_links()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.clinic_name IS DISTINCT FROM OLD.clinic_name THEN
    NEW.clinic_id := public.resolve_entity_id('clinic', NEW.clinic_name);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_sync_case_request_identity ON public.case_requests;
CREATE TRIGGER trg_sync_case_request_identity
  BEFORE INSERT OR UPDATE OF clinic_name ON public.case_requests
  FOR EACH ROW EXECUTE FUNCTION public.sync_case_request_identity_links();

-- appointments --------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_appointment_identity_links()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.provider_name IS DISTINCT FROM OLD.provider_name THEN
    NEW.doctor_entity_id := public.resolve_entity_id('doctor', NEW.provider_name);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_sync_appointment_identity ON public.appointments;
CREATE TRIGGER trg_sync_appointment_identity
  BEFORE INSERT OR UPDATE OF provider_name ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.sync_appointment_identity_links();

-- user_assignments ----------------------------------------
CREATE OR REPLACE FUNCTION public.sync_user_assignment_identity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.assignment_type IN ('clinic','doctor','lab','company') THEN
    IF NEW.assignment_entity_id IS NULL OR TG_OP = 'INSERT'
       OR NEW.assignment_value IS DISTINCT FROM OLD.assignment_value THEN
      NEW.assignment_entity_id := coalesce(
        public.resolve_entity_id(NEW.assignment_type, NEW.assignment_value),
        NEW.assignment_entity_id);
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_sync_user_assignment_identity ON public.user_assignments;
CREATE TRIGGER trg_sync_user_assignment_identity
  BEFORE INSERT OR UPDATE OF assignment_value, assignment_entity_id ON public.user_assignments
  FOR EACH ROW EXECUTE FUNCTION public.sync_user_assignment_identity();

-- Admin health summary for the review screen ---------------
CREATE OR REPLACE FUNCTION public.identity_health()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE res jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'admin only'; END IF;
  SELECT jsonb_build_object(
    'projects_total', (SELECT count(*) FROM patients),
    'projects_unlinked_clinic', (SELECT count(*) FROM patients WHERE clinic_id IS NULL AND public.norm_entity_name(clinic_name) IS NOT NULL),
    'projects_unlinked_doctor', (SELECT count(*) FROM patients WHERE doctor_id IS NULL AND public.norm_entity_name(doctor_name) IS NOT NULL),
    'projects_unlinked_lab', (SELECT count(*) FROM patients WHERE lab_id IS NULL AND public.norm_entity_name(lab_name) IS NOT NULL),
    'projects_unlinked_company', (SELECT count(*) FROM patients WHERE company_id IS NULL AND public.norm_entity_name(company_name) IS NOT NULL),
    'assignments_unlinked', (SELECT count(*) FROM user_assignments WHERE assignment_type IN ('clinic','doctor','lab','company') AND assignment_entity_id IS NULL),
    'appointments_unlinked', (SELECT count(*) FROM appointments WHERE doctor_entity_id IS NULL AND public.norm_entity_name(provider_name) IS NOT NULL),
    'review_open', (SELECT count(*) FROM identity_review_queue WHERE status = 'open'),
    'name_fallback_enabled', public.identity_name_fallback_enabled()
  ) INTO res;
  RETURN res;
END $$;
REVOKE ALL ON FUNCTION public.identity_health() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.identity_health() TO authenticated;

-- Resolve one queue item: link it and close the entry -------
CREATE OR REPLACE FUNCTION public.identity_resolve_review(_queue_id uuid, _entity_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q record; ent record; run uuid := gen_random_uuid();
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'admin only'; END IF;
  SELECT * INTO q FROM public.identity_review_queue WHERE id = _queue_id;
  IF q IS NULL THEN RAISE EXCEPTION 'review item not found'; END IF;
  SELECT * INTO ent FROM public.settings_entities WHERE id = _entity_id;
  IF ent IS NULL THEN RAISE EXCEPTION 'record not found'; END IF;
  IF ent.entity_type IS DISTINCT FROM q.kind THEN
    RAISE EXCEPTION 'cannot link a % record to a % field', ent.entity_type, q.kind;
  END IF;

  IF q.source_table = 'patients' THEN
    IF q.field = 'clinic_id' THEN
      UPDATE patients SET clinic_id = _entity_id, clinic_name = ent.entity_name WHERE id = q.source_id;
    ELSIF q.field = 'doctor_id' THEN
      UPDATE patients SET doctor_id = _entity_id, doctor_name = ent.entity_name WHERE id = q.source_id;
    ELSIF q.field = 'lab_id' THEN
      UPDATE patients SET lab_id = _entity_id, lab_name = ent.entity_name WHERE id = q.source_id;
    ELSIF q.field = 'company_id' THEN
      UPDATE patients SET company_id = _entity_id, company_name = ent.entity_name WHERE id = q.source_id;
    END IF;
  ELSIF q.source_table = 'case_requests' AND q.field = 'clinic_id' THEN
    UPDATE case_requests SET clinic_id = _entity_id, clinic_name = ent.entity_name WHERE id = q.source_id;
  ELSIF q.source_table = 'appointments' AND q.field = 'doctor_entity_id' THEN
    UPDATE appointments SET doctor_entity_id = _entity_id, provider_name = ent.entity_name WHERE id = q.source_id;
  ELSE
    RAISE EXCEPTION 'unsupported review target %.%', q.source_table, q.field;
  END IF;

  INSERT INTO public.identity_backfill_log (run_id, source_table, source_id, column_name, old_value, new_value, matched_on)
  VALUES (run, q.source_table, q.source_id, q.field, NULL, _entity_id, 'manual_review');

  UPDATE public.identity_review_queue
     SET status = 'resolved', resolved_entity_id = _entity_id, resolved_by = auth.uid(), resolved_at = now()
   WHERE id = _queue_id;
END $$;
REVOKE ALL ON FUNCTION public.identity_resolve_review(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.identity_resolve_review(uuid, uuid) TO authenticated;