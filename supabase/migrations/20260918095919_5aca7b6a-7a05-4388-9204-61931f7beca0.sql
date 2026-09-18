CREATE OR REPLACE FUNCTION public.delegations_enforce_access()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (public.has_role(NEW.assigned_by, 'admin') OR public.can_access_patient(NEW.assigned_by, NEW.patient_id)) THEN
    RAISE EXCEPTION 'Refused: you cannot see this project, so you cannot hand its work to anyone.';
  END IF;
  IF NOT (public.has_role(NEW.assigned_to, 'admin') OR public.can_access_patient(NEW.assigned_to, NEW.patient_id)) THEN
    RAISE EXCEPTION 'Refused: that person cannot see this project. Give them access to the project first — handing work over does not grant access.';
  END IF;
  RETURN NEW;
END;
$function$;