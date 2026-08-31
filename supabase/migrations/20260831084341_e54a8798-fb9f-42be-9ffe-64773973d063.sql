CREATE OR REPLACE FUNCTION public.set_share_token_pin(_target text, _id uuid, _pin text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _hash text;
  _allowed boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  IF _target = 'plan' THEN
    _allowed := public.has_role(auth.uid(), 'admin') OR public.can_access_plan_by_id(auth.uid(), _id);
  ELSIF _target = 'phase' THEN
    _allowed := public.has_role(auth.uid(), 'admin') OR public.can_access_plan(auth.uid(), _id);
  ELSE
    RAISE EXCEPTION 'invalid target';
  END IF;

  IF NOT _allowed THEN
    RAISE EXCEPTION 'not permitted';
  END IF;

  IF _pin IS NULL OR btrim(_pin) = '' THEN
    _hash := NULL;
  ELSE
    IF length(btrim(_pin)) < 4 OR length(btrim(_pin)) > 12 THEN
      RAISE EXCEPTION 'pin must be 4-12 characters';
    END IF;
    _hash := encode(extensions.digest(btrim(_pin) || _id::text, 'sha256'), 'hex');
  END IF;

  IF _target = 'plan' THEN
    UPDATE public.treatment_plans
       SET share_token_pin_hash = _hash,
           share_token_pin_set_at = CASE WHEN _hash IS NULL THEN NULL ELSE now() END
     WHERE id = _id;
  ELSE
    UPDATE public.phases
       SET share_token_pin_hash = _hash,
           share_token_pin_set_at = CASE WHEN _hash IS NULL THEN NULL ELSE now() END
     WHERE id = _id;
  END IF;
END;
$function$;