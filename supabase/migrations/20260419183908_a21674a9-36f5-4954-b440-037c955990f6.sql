
-- Helper to safely insert a task only if no open task with same title exists for the patient
CREATE OR REPLACE FUNCTION public.ensure_auto_task(_patient_id uuid, _title text, _description text, _created_by uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF _patient_id IS NULL OR _created_by IS NULL THEN RETURN; END IF;
  IF EXISTS (
    SELECT 1 FROM public.tasks
    WHERE patient_id = _patient_id AND title = _title AND COALESCE(status, '') <> 'completed'
  ) THEN RETURN; END IF;

  INSERT INTO public.tasks (patient_id, title, description, status, created_by)
  VALUES (_patient_id, _title, _description, 'todo', _created_by);
END;
$$;

-- 1. New patient → capture records task
CREATE OR REPLACE FUNCTION public.tg_patient_auto_task()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.ensure_auto_task(NEW.id, 'Capture initial photos & scans', 'Auto-created on project creation', COALESCE(NEW.user_id, NEW.primary_user_id));
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_patient_auto_task ON public.patients;
CREATE TRIGGER trg_patient_auto_task AFTER INSERT ON public.patients
FOR EACH ROW EXECUTE FUNCTION public.tg_patient_auto_task();

-- 2. First clinical finding → prepare plan task
CREATE OR REPLACE FUNCTION public.tg_finding_auto_task()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.ensure_auto_task(NEW.patient_id, 'Prepare treatment plan', 'Auto-created after first clinical finding', NEW.provider_id);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_finding_auto_task ON public.clinical_findings;
CREATE TRIGGER trg_finding_auto_task AFTER INSERT ON public.clinical_findings
FOR EACH ROW EXECUTE FUNCTION public.tg_finding_auto_task();

-- 3. Plan finalized → send Rx to lab task
CREATE OR REPLACE FUNCTION public.tg_plan_finalized_auto_task()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _pid uuid;
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.is_finalized = true) OR
     (TG_OP = 'UPDATE' AND COALESCE(OLD.is_finalized, false) = false AND NEW.is_finalized = true) THEN
    SELECT patient_id INTO _pid FROM public.phases WHERE id = NEW.phase_id;
    IF _pid IS NOT NULL THEN
      PERFORM public.ensure_auto_task(_pid, 'Send Rx to lab', 'Auto-created after plan finalization', auth.uid());
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_plan_finalized_auto_task ON public.treatment_plans;
CREATE TRIGGER trg_plan_finalized_auto_task AFTER INSERT OR UPDATE ON public.treatment_plans
FOR EACH ROW EXECUTE FUNCTION public.tg_plan_finalized_auto_task();

-- 4. Production job created → collect payment task
CREATE OR REPLACE FUNCTION public.tg_job_auto_task()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.patient_id IS NOT NULL THEN
    PERFORM public.ensure_auto_task(NEW.patient_id, 'Confirm deposit / payment for production', 'Auto-created when production job started', COALESCE(NEW.created_by, auth.uid()));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_job_auto_task ON public.production_jobs;
CREATE TRIGGER trg_job_auto_task AFTER INSERT ON public.production_jobs
FOR EACH ROW EXECUTE FUNCTION public.tg_job_auto_task();
