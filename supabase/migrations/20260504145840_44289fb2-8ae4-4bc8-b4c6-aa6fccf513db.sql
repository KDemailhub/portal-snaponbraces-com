CREATE TABLE IF NOT EXISTS public.patient_capture_tokens (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_patient_capture_tokens_patient ON public.patient_capture_tokens(patient_id) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_patient_capture_tokens_active ON public.patient_capture_tokens(patient_id) WHERE revoked_at IS NULL;

ALTER TABLE public.patient_capture_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users with patient access can read capture tokens"
  ON public.patient_capture_tokens FOR SELECT
  TO authenticated
  USING (public.can_access_patient(auth.uid(), patient_id));

CREATE POLICY "Users with patient access can insert capture tokens"
  ON public.patient_capture_tokens FOR INSERT
  TO authenticated
  WITH CHECK (public.can_access_patient(auth.uid(), patient_id));

CREATE POLICY "Users with patient access can update capture tokens"
  ON public.patient_capture_tokens FOR UPDATE
  TO authenticated
  USING (public.can_access_patient(auth.uid(), patient_id));

CREATE OR REPLACE FUNCTION public.resolve_capture_token(_token TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT patient_id FROM public.patient_capture_tokens
  WHERE token = _token AND revoked_at IS NULL
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_capture_token(TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.issue_capture_token(_patient_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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

  new_token := encode(gen_random_bytes(18), 'base64');
  new_token := replace(replace(replace(new_token, '/', '_'), '+', '-'), '=', '');

  INSERT INTO public.patient_capture_tokens(patient_id, token, created_by)
  VALUES (_patient_id, new_token, auth.uid());

  RETURN new_token;
END;
$$;

GRANT EXECUTE ON FUNCTION public.issue_capture_token(UUID) TO authenticated;