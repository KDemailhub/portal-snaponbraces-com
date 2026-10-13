CREATE OR REPLACE FUNCTION public.set_org_currency(_org uuid, _currency text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c text := NULLIF(upper(trim(_currency)), '');
BEGIN
  IF NOT public.can_manage_org_prices(_org) THEN
    RAISE EXCEPTION 'Not allowed to edit this organisation''s currency' USING ERRCODE = '42501';
  END IF;
  IF c IS NOT NULL AND c !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'Currency must be a 3-letter code' USING ERRCODE = '22023';
  END IF;
  UPDATE public.organisations SET default_currency = c, updated_at = now() WHERE id = _org;
  INSERT INTO public.audit_logs(user_id, action, target_type, target_id, details)
  VALUES (auth.uid(), 'Organisation currency updated', 'organisation', _org::text, 'currency=' || COALESCE(c, 'USD'));
END $$;
REVOKE ALL ON FUNCTION public.set_org_currency(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_org_currency(uuid, text) TO authenticated;