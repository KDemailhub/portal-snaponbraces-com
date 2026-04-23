-- Emitter for treatment_plans status transitions
CREATE OR REPLACE FUNCTION public.emit_treatment_plan_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_patient_id uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
    -- Resolve patient via phase
    SELECT p.patient_id INTO v_patient_id
    FROM public.phases p WHERE p.id = NEW.phase_id;

    IF NEW.status = 'approved' THEN
      PERFORM public.emit_event(
        'treatment_plan.approved','treatment_plan', NEW.id, v_patient_id,
        jsonb_build_object('plan_name', NEW.plan_name, 'phase_id', NEW.phase_id,
                           'old_status', OLD.status, 'new_status', NEW.status), NULL
      );
    ELSIF NEW.status = 'completed' THEN
      PERFORM public.emit_event(
        'treatment_plan.completed','treatment_plan', NEW.id, v_patient_id,
        jsonb_build_object('plan_name', NEW.plan_name, 'phase_id', NEW.phase_id,
                           'old_status', OLD.status, 'new_status', NEW.status), NULL
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_emit_treatment_plan_status_change ON public.treatment_plans;
CREATE TRIGGER trg_emit_treatment_plan_status_change
AFTER UPDATE OF status ON public.treatment_plans
FOR EACH ROW EXECUTE FUNCTION public.emit_treatment_plan_status_change();