DO $$
DECLARE checks jsonb; failures integer;
BEGIN
  checks := public.invoice_draft_leave_selftest();
  SELECT count(*) INTO failures FROM jsonb_array_elements(checks) r WHERE (r->>'passed')::boolean IS NOT TRUE;
  IF failures <> 8 THEN RAISE EXCEPTION 'Expected eight failing-before invoice checks, got %: %', failures, checks; END IF;
END;
$$;
CREATE OR REPLACE FUNCTION public.invoices_enforce_draft_leave()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE _missing text[] := '{}';
BEGIN
  IF lower(coalesce(OLD.status,'')) = 'draft'
     AND lower(coalesce(NEW.status,'')) IN ('sent','approved') THEN
    IF NEW.merchant_details IS NULL OR jsonb_typeof(NEW.merchant_details) <> 'object'
       OR btrim(coalesce(NEW.merchant_details->>'name','')) = '' THEN
      _missing := array_append(_missing, 'issuer name');
    END IF;
    IF NEW.merchant_details IS NULL OR jsonb_typeof(NEW.merchant_details) <> 'object'
       OR btrim(coalesce(NEW.merchant_details->>'address','')) = '' THEN
      _missing := array_append(_missing, 'issuer address');
    END IF;
    IF NEW.items IS NULL OR jsonb_typeof(NEW.items) IS DISTINCT FROM 'array' THEN
      _missing := array_append(_missing, 'invoice items');
    ELSIF jsonb_array_length(NEW.items) = 0 THEN
      _missing := array_append(_missing, 'invoice items');
    END IF;
    IF array_length(_missing,1) > 0 THEN
      RAISE EXCEPTION 'Cannot issue invoice % — please add: %.', coalesce(OLD.invoice_number, OLD.id::text), array_to_string(_missing, ', ')
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
DO $$
DECLARE checks jsonb;
BEGIN
  checks := public.invoice_draft_leave_selftest();
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(checks) r WHERE (r->>'passed')::boolean IS NOT TRUE) THEN
    RAISE EXCEPTION 'Invoice regression checks failed after correction: %', checks;
  END IF;
END;
$$;