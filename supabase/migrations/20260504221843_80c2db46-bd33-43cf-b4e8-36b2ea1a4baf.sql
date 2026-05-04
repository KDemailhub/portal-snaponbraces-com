CREATE OR REPLACE FUNCTION public.set_patient_portal_pin(_patient_id uuid, _pin text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_access_patient(auth.uid(), _patient_id) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF _pin IS NULL OR length(trim(_pin)) = 0 THEN
    UPDATE public.patients
       SET share_token_pin_hash = NULL, share_token_pin_set_at = NULL
     WHERE id = _patient_id;
  ELSIF length(_pin) < 4 OR length(_pin) > 12 THEN
    RAISE EXCEPTION 'pin must be 4-12 chars';
  ELSE
    UPDATE public.patients
       SET share_token_pin_hash = public.hash_portal_pin(_patient_id, _pin),
           share_token_pin_set_at = now()
     WHERE id = _patient_id;
  END IF;
END;
$$;