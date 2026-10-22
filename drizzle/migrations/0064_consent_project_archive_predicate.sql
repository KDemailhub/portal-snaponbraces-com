DO $repair$
DECLARE definition text;
BEGIN
 SELECT pg_get_functiondef('public.finalize_consent_signature(jsonb)'::regprocedure) INTO definition;
 definition := replace(definition, 'WHERE id=_patient AND is_deleted IS NOT TRUE', 'WHERE id=_patient AND archived_at IS NULL');
 EXECUTE definition;
END $repair$;