CREATE OR REPLACE FUNCTION public.emit_shipment_lifecycle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_patient_id uuid;
BEGIN
  IF NEW.job_ids IS NOT NULL AND array_length(NEW.job_ids, 1) > 0 THEN
    SELECT pj.patient_id INTO v_patient_id
      FROM public.production_jobs pj
     WHERE pj.id = ANY(NEW.job_ids) AND pj.patient_id IS NOT NULL
     LIMIT 1;
  END IF;

  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_event(
      'shipment.created','shipment', NEW.id, v_patient_id,
      jsonb_build_object('tracking_number', NEW.tracking_number,
                         'courier_name', NEW.courier_name,
                         'job_ids', to_jsonb(NEW.job_ids)),
      NULL
    );
  ELSIF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'delivered' THEN
    PERFORM public.emit_event(
      'shipment.delivered','shipment', NEW.id, v_patient_id,
      jsonb_build_object('tracking_number', NEW.tracking_number,
                         'courier_name', NEW.courier_name,
                         'job_ids', to_jsonb(NEW.job_ids),
                         'delivery_date', NEW.delivery_date),
      NULL
    );
  END IF;
  RETURN NEW;
END;
$function$;