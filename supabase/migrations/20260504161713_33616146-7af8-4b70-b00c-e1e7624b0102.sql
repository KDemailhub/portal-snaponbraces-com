CREATE OR REPLACE FUNCTION public.issue_capture_token(_patient_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  existing TEXT;
  new_token TEXT;
BEGIN
  IF NOT public.can_access_patient(auth.uid(), _patient_id) THEN
    RAISE EXCEPTION 'access denied';
  END IF;

  SELECT token INTO existing FROM public.patient_capture_tokens
  WHERE patient_id = _patient_id AND revoked_at IS NULL LIMIT 1;
  IF existing IS NOT NULL THEN
    RETURN existing;
  END IF;

  new_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  new_token := substr(new_token, 1, 24);

  INSERT INTO public.patient_capture_tokens(patient_id, token, created_by)
  VALUES (_patient_id, new_token, auth.uid());

  RETURN new_token;
END;
$function$;