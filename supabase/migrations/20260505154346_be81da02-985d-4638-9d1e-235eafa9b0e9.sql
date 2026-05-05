
CREATE OR REPLACE FUNCTION public.auto_create_invoice_on_job_completion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_patient RECORD;
  v_existing uuid;
  v_uid uuid;
BEGIN
  -- Only act on transition INTO 'completed'
  IF NEW.status IS DISTINCT FROM 'completed' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'completed' THEN
    RETURN NEW;
  END IF;
  IF NEW.patient_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Idempotency: skip if any invoice already references this job
  SELECT id INTO v_existing
  FROM public.invoices
  WHERE production_job_id = NEW.id
    AND COALESCE(is_deleted, false) = false
  LIMIT 1;
  IF v_existing IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT p.id, p.name, p.clinic_name, p.lab_name, p.company_name,
         p.user_id, p.primary_user_id
  INTO v_patient
  FROM public.patients p
  WHERE p.id = NEW.patient_id;

  IF v_patient.id IS NULL THEN
    RETURN NEW;
  END IF;

  v_uid := COALESCE(NEW.created_by, v_patient.primary_user_id, v_patient.user_id);
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.invoices (
    user_id, patient_id, patient_name, status, amount_usd,
    type, items, client_details, production_job_id,
    case_request_id, phase_id, primary_user_id
  ) VALUES (
    v_uid,
    v_patient.id,
    v_patient.name,
    'draft',
    0,
    'standard',
    jsonb_build_array(jsonb_build_object(
      'description', 'Production: ' || COALESCE(NEW.job_type, 'Job') ||
                     COALESCE(' (' || NEW.display_id || ')', ''),
      'quantity', 1,
      'unit_price', 0,
      'amount', 0
    )),
    jsonb_build_object(
      'name', v_patient.name,
      'clinic_name', v_patient.clinic_name,
      'lab_name', v_patient.lab_name,
      'company_name', v_patient.company_name
    ),
    NEW.id,
    NEW.case_request_id,
    NEW.phase_id,
    v_patient.primary_user_id
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_invoice_on_job_complete ON public.production_jobs;
CREATE TRIGGER trg_auto_invoice_on_job_complete
AFTER INSERT OR UPDATE OF status ON public.production_jobs
FOR EACH ROW
EXECUTE FUNCTION public.auto_create_invoice_on_job_completion();
