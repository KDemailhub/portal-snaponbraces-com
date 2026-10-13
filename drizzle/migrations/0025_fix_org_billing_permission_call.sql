CREATE OR REPLACE FUNCTION public.update_org_billing_profile(_org uuid, _legal_name text, _tax_identifier text, _billing_address text, _invoice_prefix text, _invoice_footer text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.can_manage_org_prices(auth.uid(), _org) THEN
    RAISE EXCEPTION 'Not allowed to edit this organisation''s billing details' USING ERRCODE = '42501';
  END IF;
  UPDATE public.organisations SET
    legal_name = NULLIF(trim(_legal_name), ''),
    tax_identifier = NULLIF(trim(_tax_identifier), ''),
    billing_address = NULLIF(trim(_billing_address), ''),
    invoice_prefix = NULLIF(upper(trim(_invoice_prefix)), ''),
    invoice_footer = NULLIF(trim(_invoice_footer), ''),
    updated_at = now()
  WHERE id = _org;
  INSERT INTO public.audit_logs(user_id, action, target_type, target_id, target_name, details)
  VALUES (auth.uid(), 'Organisation billing details updated', 'organisation', _org::text, _legal_name,
          'prefix=' || COALESCE(NULLIF(upper(trim(_invoice_prefix)), ''), 'INV'));
END $$;

CREATE OR REPLACE FUNCTION public.set_org_currency(_org uuid, _currency text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c text := NULLIF(upper(trim(_currency)), '');
BEGIN
  IF NOT public.can_manage_org_prices(auth.uid(), _org) THEN
    RAISE EXCEPTION 'Not allowed to edit this organisation''s currency' USING ERRCODE = '42501';
  END IF;
  IF c IS NOT NULL AND c !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'Currency must be a 3-letter code' USING ERRCODE = '22023';
  END IF;
  UPDATE public.organisations SET default_currency = c, updated_at = now() WHERE id = _org;
  INSERT INTO public.audit_logs(user_id, action, target_type, target_id, details)
  VALUES (auth.uid(), 'Organisation currency updated', 'organisation', _org::text, 'currency=' || COALESCE(c, 'USD'));
END $$;