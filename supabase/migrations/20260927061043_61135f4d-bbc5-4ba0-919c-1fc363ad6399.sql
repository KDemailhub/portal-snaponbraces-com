ALTER TABLE public.organisations ADD COLUMN IF NOT EXISTS default_currency text
  CHECK (default_currency IS NULL OR default_currency ~ '^[A-Z]{3}$');

ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS fx_source text,
  ADD COLUMN IF NOT EXISTS fx_captured_at timestamptz;

ALTER TABLE public.signed_consents
  ADD COLUMN IF NOT EXISTS signed_by_guardian boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS patient_is_minor boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS guardian_name text,
  ADD COLUMN IF NOT EXISTS guardian_relationship text,
  ADD COLUMN IF NOT EXISTS guardian_phone text,
  ADD COLUMN IF NOT EXISTS guardian_id_proof text;

CREATE OR REPLACE FUNCTION public.signed_consents_guardian_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _age integer;
BEGIN
  SELECT patient_age INTO _age FROM public.patients WHERE id = NEW.patient_id;
  IF _age IS NOT NULL AND _age < 18 THEN
    NEW.patient_is_minor := true;
    IF NOT COALESCE(NEW.signed_by_guardian, false)
       OR COALESCE(btrim(NEW.guardian_name), '') = ''
       OR COALESCE(btrim(NEW.guardian_relationship), '') = '' THEN
      RAISE EXCEPTION 'Patient is under 18: a parent or guardian must sign, with name and relationship'
        USING ERRCODE = '22023';
    END IF;
  END IF;
  IF COALESCE(NEW.signed_by_guardian, false)
     AND (COALESCE(btrim(NEW.guardian_name), '') = '' OR COALESCE(btrim(NEW.guardian_relationship), '') = '') THEN
    RAISE EXCEPTION 'Guardian signing needs the guardian name and relationship' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_signed_consents_guardian_guard ON public.signed_consents;
CREATE TRIGGER trg_signed_consents_guardian_guard
  BEFORE INSERT ON public.signed_consents
  FOR EACH ROW EXECUTE FUNCTION public.signed_consents_guardian_guard();