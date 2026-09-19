CREATE OR REPLACE FUNCTION public.delegations_enforce_access()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT'
     AND NOT public.has_permission(NEW.assigned_by, 'delegation', 'assign') THEN
    RAISE EXCEPTION 'Refused: your role is not allowed to hand work over. Ask an administrator to enable Hand work to others in the permissions grid.';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.assigned_by IS DISTINCT FROM OLD.assigned_by THEN
    RAISE EXCEPTION 'Refused: the person who handed out this work cannot be changed.';
  END IF;

  IF NOT (public.has_role(NEW.assigned_by, 'admin') OR public.can_access_patient(NEW.assigned_by, NEW.patient_id)) THEN
    RAISE EXCEPTION 'Refused: you cannot see this project, so you cannot hand its work to anyone.';
  END IF;
  IF NOT (public.has_role(NEW.assigned_to, 'admin') OR public.can_access_patient(NEW.assigned_to, NEW.patient_id)) THEN
    RAISE EXCEPTION 'Refused: that person cannot see this project. Give them access to the project first — handing work over does not grant access.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS delegations_enforce_access_trg ON public.delegations;
CREATE TRIGGER delegations_enforce_access_trg
BEFORE INSERT OR UPDATE OF assigned_by, assigned_to, patient_id ON public.delegations
FOR EACH ROW EXECUTE FUNCTION public.delegations_enforce_access();