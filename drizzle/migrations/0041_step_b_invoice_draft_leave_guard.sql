CREATE OR REPLACE FUNCTION public.invoices_enforce_draft_leave()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _missing text[] := '{}';
BEGIN
  IF lower(coalesce(OLD.status,'')) = 'draft'
     AND lower(coalesce(NEW.status,'')) IN ('sent','approved') THEN
    IF NEW.merchant_details IS NULL OR jsonb_typeof(NEW.merchant_details) <> 'object'
       OR btrim(coalesce(NEW.merchant_details->>'name','')) = '' THEN
      _missing := _missing || 'issuer legal name'; END IF;
    IF NEW.merchant_details IS NULL OR jsonb_typeof(NEW.merchant_details) <> 'object'
       OR btrim(coalesce(NEW.merchant_details->>'address','')) = '' THEN
      _missing := _missing || 'issuer address'; END IF;
    IF btrim(coalesce(NEW.place_of_supply_country,'')) = '' THEN
      _missing := _missing || 'place of supply country'; END IF;
    IF NEW.items IS NULL OR jsonb_typeof(NEW.items) <> 'array' OR jsonb_array_length(NEW.items) = 0 THEN
      _missing := _missing || 'line items'; END IF;
    IF array_length(_missing,1) > 0 THEN
      RAISE EXCEPTION 'Cannot send % — missing: %', coalesce(OLD.invoice_number, OLD.id::text), array_to_string(_missing, ', ')
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS invoices_enforce_draft_leave ON public.invoices;
CREATE TRIGGER invoices_enforce_draft_leave
  BEFORE UPDATE OF status ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.invoices_enforce_draft_leave();