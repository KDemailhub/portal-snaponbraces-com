CREATE OR REPLACE FUNCTION public.enforce_procedure_attribution()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _who uuid;
  _ids uuid[];
BEGIN
  IF NEW.status = 'completed'
     AND (TG_OP = 'INSERT' OR COALESCE(OLD.status, '') <> 'completed')
     AND NEW.performed_by_entity_id IS NULL THEN
    -- Resolve only when the person completing it is linked to exactly one
    -- active clinician record. Never guess between several.
    _who := COALESCE(NEW.completed_by, NEW.provider_id, auth.uid());
    IF _who IS NOT NULL THEN
      SELECT array_agg(DISTINCT eu.entity_id) INTO _ids
      FROM entity_users eu
      JOIN settings_entities se ON se.id = eu.entity_id
      WHERE eu.user_id = _who AND eu.removed_at IS NULL
        AND se.entity_type = 'doctor' AND se.is_deleted IS NOT TRUE;
      IF array_length(_ids, 1) = 1 THEN
        NEW.performed_by_entity_id := _ids[1];
      END IF;
    END IF;
    IF NEW.performed_by_entity_id IS NULL THEN
      RAISE EXCEPTION 'A performer must be attributed before marking this procedure completed. Set performed_by_entity_id (the clinician who performed the work).'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;