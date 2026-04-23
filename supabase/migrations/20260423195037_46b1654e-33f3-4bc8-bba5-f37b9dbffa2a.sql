CREATE OR REPLACE FUNCTION public.emit_event(_event_type text, _aggregate_type text, _aggregate_id uuid, _patient_id uuid DEFAULT NULL::uuid, _payload jsonb DEFAULT '{}'::jsonb, _caused_by uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _new_id uuid;
  _depth integer := 0;
  _actor uuid := auth.uid();
  _actor_type text := CASE WHEN auth.uid() IS NULL THEN 'system' ELSE 'user' END;
BEGIN
  IF _caused_by IS NOT NULL THEN
    SELECT depth + 1 INTO _depth FROM public.domain_events WHERE id = _caused_by;
    IF _depth IS NULL THEN _depth := 0; END IF;
    IF _depth > 5 THEN
      RAISE WARNING 'emit_event: max chain depth exceeded for %', _event_type;
      RETURN NULL;
    END IF;
  END IF;

  INSERT INTO public.domain_events (
    event_type, aggregate_type, aggregate_id, patient_id,
    payload, caused_by_event_id, depth, actor_id, actor_type,
    next_attempt_at
  ) VALUES (
    _event_type, _aggregate_type, _aggregate_id, _patient_id,
    COALESCE(_payload, '{}'::jsonb), _caused_by, _depth, _actor, _actor_type,
    now()
  )
  RETURNING id INTO _new_id;

  RETURN _new_id;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'emit_event failed for %: %', _event_type, SQLERRM;
  RETURN NULL;
END;
$function$;