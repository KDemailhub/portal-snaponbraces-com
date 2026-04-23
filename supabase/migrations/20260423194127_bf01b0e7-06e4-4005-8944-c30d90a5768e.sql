-- Upgrade shipment emitter: derive patient_id (project id) from linked production_jobs
CREATE OR REPLACE FUNCTION public.emit_shipment_lifecycle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_patient_id uuid;
  v_job_ids uuid[];
BEGIN
  -- Resolve the project id (patient_id) via any linked production job.
  -- patient_id is the universal project identifier; shipments belong to projects via job_ids.
  IF NEW.job_ids IS NOT NULL AND array_length(NEW.job_ids, 1) > 0 THEN
    v_job_ids := NEW.job_ids;
    SELECT pj.patient_id INTO v_patient_id
      FROM public.production_jobs pj
     WHERE pj.id = ANY(v_job_ids) AND pj.patient_id IS NOT NULL
     LIMIT 1;
  END IF;

  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_event(
      'shipment.created','shipment', NEW.id, v_patient_id,
      jsonb_build_object('tracking_number', NEW.tracking_number,
                         'carrier', NEW.carrier,
                         'job_ids', to_jsonb(NEW.job_ids)),
      NULL
    );
  ELSIF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'delivered' THEN
    PERFORM public.emit_event(
      'shipment.delivered','shipment', NEW.id, v_patient_id,
      jsonb_build_object('tracking_number', NEW.tracking_number,
                         'carrier', NEW.carrier,
                         'job_ids', to_jsonb(NEW.job_ids),
                         'delivered_at', NEW.delivered_at),
      NULL
    );
  END IF;
  RETURN NEW;
END;
$function$;