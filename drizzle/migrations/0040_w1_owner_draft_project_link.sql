CREATE OR REPLACE FUNCTION public.case_requests_guard_conversion_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF public.has_role(auth.uid(), 'admin') OR public.can_author_plans(auth.uid()) IS TRUE THEN
    RETURN NEW;
  END IF;
  IF NEW.converted_at IS DISTINCT FROM OLD.converted_at THEN
    RAISE EXCEPTION 'conversion_staff_only' USING ERRCODE = '42501',
      HINT = 'Only lab staff may convert a case request.';
  END IF;
  IF NEW.patient_id IS DISTINCT FROM OLD.patient_id THEN
    -- W1: owner may relink only their own unsubmitted, unconverted draft,
    -- and only to a project they can access.
    IF OLD.user_id IS DISTINCT FROM auth.uid()
       OR OLD.is_submitted IS TRUE
       OR OLD.converted_at IS NOT NULL
       OR (NEW.patient_id IS NOT NULL
           AND public.can_access_patient(auth.uid(), NEW.patient_id) IS NOT TRUE) THEN
      RAISE EXCEPTION 'conversion_staff_only' USING ERRCODE = '42501',
        HINT = 'Only your own unsubmitted draft may be linked, and only to a project you can access.';
    END IF;
  END IF;
  RETURN NEW;
END $function$;