CREATE OR REPLACE FUNCTION public.validate_caller_entity_id(_kind text, _id uuid, _clinic uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _caller uuid := auth.uid();
BEGIN
  IF _caller IS NULL OR _id IS NULL OR _kind NOT IN ('clinic','doctor','lab','company') THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM settings_entities se WHERE se.id=_id AND se.entity_type=_kind AND coalesce(se.is_deleted,false)=false) THEN RETURN NULL; END IF;
  IF has_role(_caller,'admin') THEN RETURN _id; END IF;

  IF _kind='clinic' THEN
    IF EXISTS (SELECT 1 FROM user_assignments ua WHERE ua.user_id=_caller AND ua.assignment_type='clinic'
                 AND ua.assignment_entity_id=_id AND (ua.expires_at IS NULL OR ua.expires_at>now()))
       OR EXISTS (SELECT 1 FROM entity_users eu WHERE eu.user_id=_caller AND eu.entity_id=_id AND eu.removed_at IS NULL)
    THEN RETURN _id; END IF;
    RETURN NULL;
  ELSIF _kind='doctor' THEN
    IF EXISTS (SELECT 1 FROM user_assignments ua WHERE ua.user_id=_caller AND ua.assignment_type='doctor'
                 AND ua.assignment_entity_id=_id AND (ua.expires_at IS NULL OR ua.expires_at>now()))
       OR EXISTS (SELECT 1 FROM entity_users eu WHERE eu.user_id=_caller AND eu.entity_id=_id AND eu.removed_at IS NULL)
    THEN RETURN _id; END IF;
    -- affiliated with the request's clinic, and the caller holds that clinic
    IF _clinic IS NOT NULL
       AND EXISTS (SELECT 1 FROM entity_affiliations ea WHERE ea.doctor_id=_id AND ea.clinic_id=_clinic
                     AND (ea.ended_on IS NULL OR ea.ended_on > current_date))
       AND EXISTS (SELECT 1 FROM user_assignments ua WHERE ua.user_id=_caller AND ua.assignment_type='clinic'
                     AND ua.assignment_entity_id=_clinic AND (ua.expires_at IS NULL OR ua.expires_at>now()))
    THEN RETURN _id; END IF;
    RETURN NULL;
  ELSIF _kind='lab' THEN
    -- lab users submitting for their own lab (typed check), otherwise the global active lab catalogue
    IF EXISTS (SELECT 1 FROM user_assignments ua WHERE ua.user_id=_caller AND ua.assignment_type='lab'
                 AND ua.assignment_entity_id=_id AND (ua.expires_at IS NULL OR ua.expires_at>now()))
    THEN RETURN _id; END IF;
    RETURN _id; -- active lab entity already proven above (B5: global catalogue)
  ELSE
    RETURN NULL; -- company: admin-only on intake (B5)
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.resolve_caller_entity_id(_kind text, _raw text, _clinic uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _n int; _id uuid;
BEGIN
  IF auth.uid() IS NULL OR norm_entity_name(_raw) IS NULL THEN RETURN NULL; END IF;
  SELECT count(*) INTO _n FROM settings_entities se
   WHERE coalesce(se.is_deleted,false)=false AND se.entity_type=_kind
     AND norm_entity_name(se.entity_name)=norm_entity_name(_raw);
  IF _n <> 1 THEN RETURN NULL; END IF;
  SELECT se.id INTO _id FROM settings_entities se
   WHERE coalesce(se.is_deleted,false)=false AND se.entity_type=_kind
     AND norm_entity_name(se.entity_name)=norm_entity_name(_raw);
  RETURN validate_caller_entity_id(_kind, _id, _clinic);
END $$;

REVOKE ALL ON FUNCTION public.validate_caller_entity_id(text,uuid,uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resolve_caller_entity_id(text,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validate_caller_entity_id(text,uuid,uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.resolve_caller_entity_id(text,text,uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.sync_case_request_identity_links()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public' AS $$
DECLARE _label text := coalesce(NEW.patient_name, NEW.id::text);
        _company text := NEW.dynamic_data->>'company_name';
        _ins boolean := TG_OP='INSERT';
BEGIN
  -- clinic first; doctor scoping depends on it
  IF _ins OR NEW.clinic_id IS DISTINCT FROM OLD.clinic_id OR NEW.clinic_name IS DISTINCT FROM OLD.clinic_name THEN
    IF NEW.clinic_id IS NOT NULL THEN NEW.clinic_id := validate_caller_entity_id('clinic', NEW.clinic_id); END IF;
    IF NEW.clinic_id IS NULL THEN NEW.clinic_id := resolve_caller_entity_id('clinic', NEW.clinic_name); END IF;
    IF NEW.clinic_id IS NULL THEN PERFORM queue_identity_review('clinic','case_requests',NEW.id,_label,'clinic_name',NEW.clinic_name); END IF;
  END IF;

  IF _ins OR NEW.doctor_id IS DISTINCT FROM OLD.doctor_id OR NEW.doctor_name IS DISTINCT FROM OLD.doctor_name
         OR NEW.clinic_id IS DISTINCT FROM OLD.clinic_id THEN
    IF NEW.doctor_id IS NOT NULL THEN NEW.doctor_id := validate_caller_entity_id('doctor', NEW.doctor_id, NEW.clinic_id); END IF;
    IF NEW.doctor_id IS NULL THEN NEW.doctor_id := resolve_caller_entity_id('doctor', NEW.doctor_name, NEW.clinic_id); END IF;
    IF NEW.doctor_id IS NULL THEN PERFORM queue_identity_review('doctor','case_requests',NEW.id,_label,'doctor_name',NEW.doctor_name); END IF;
  END IF;

  IF _ins OR NEW.lab_id IS DISTINCT FROM OLD.lab_id OR NEW.lab_name IS DISTINCT FROM OLD.lab_name THEN
    IF NEW.lab_id IS NOT NULL THEN NEW.lab_id := validate_caller_entity_id('lab', NEW.lab_id); END IF;
    IF NEW.lab_id IS NULL THEN NEW.lab_id := resolve_caller_entity_id('lab', NEW.lab_name); END IF;
    IF NEW.lab_id IS NULL THEN PERFORM queue_identity_review('lab','case_requests',NEW.id,_label,'lab_name',NEW.lab_name); END IF;
  END IF;

  IF _ins OR NEW.company_id IS DISTINCT FROM OLD.company_id
         OR (NEW.dynamic_data->>'company_name') IS DISTINCT FROM (OLD.dynamic_data->>'company_name') THEN
    IF NEW.company_id IS NOT NULL THEN NEW.company_id := validate_caller_entity_id('company', NEW.company_id); END IF;
    IF NEW.company_id IS NULL THEN NEW.company_id := resolve_caller_entity_id('company', _company); END IF;
    IF NEW.company_id IS NULL THEN PERFORM queue_identity_review('company','case_requests',NEW.id,_label,'company_name',_company); END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_sync_case_request_identity ON public.case_requests;
CREATE TRIGGER trg_sync_case_request_identity
  BEFORE INSERT OR UPDATE OF clinic_name, doctor_name, lab_name, clinic_id, doctor_id, lab_id, company_id, dynamic_data
  ON public.case_requests FOR EACH ROW EXECUTE FUNCTION public.sync_case_request_identity_links();