CREATE OR REPLACE FUNCTION public.enforce_procedure_attribution()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Only guard the transition INTO 'completed'. Legacy rows already completed
  -- (or edits that keep status unchanged) are never blocked.
  IF NEW.status = 'completed'
     AND (TG_OP = 'INSERT' OR COALESCE(OLD.status, '') <> 'completed')
     AND NEW.performed_by_entity_id IS NULL THEN
    RAISE EXCEPTION 'A performer must be attributed before marking this procedure completed. Set performed_by_entity_id (the clinician who performed the work).'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_procedure_attribution ON public.procedure_records;
CREATE TRIGGER trg_enforce_procedure_attribution
BEFORE INSERT OR UPDATE ON public.procedure_records
FOR EACH ROW EXECUTE FUNCTION public.enforce_procedure_attribution();