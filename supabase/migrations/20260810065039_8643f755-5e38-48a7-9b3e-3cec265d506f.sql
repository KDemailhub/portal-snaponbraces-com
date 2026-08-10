CREATE OR REPLACE FUNCTION public.get_patient_portal_extras(_token text, _pin text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  p_id uuid; rev timestamptz; exp timestamptz; pin_hash text;
  sections jsonb; clean_pin text;
  show_consents boolean; show_balance boolean;
  consents jsonb; balance jsonb;
BEGIN
  SELECT id, share_token_revoked_at, share_token_expires_at, share_token_pin_hash, companion_sections
    INTO p_id, rev, exp, pin_hash, sections
  FROM public.patients WHERE share_token = _token::text LIMIT 1;

  IF p_id IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF rev IS NOT NULL THEN RETURN jsonb_build_object('error','revoked'); END IF;
  IF exp IS NOT NULL AND exp < now() THEN RETURN jsonb_build_object('error','expired'); END IF;

  IF pin_hash IS NOT NULL THEN
    clean_pin := trim(COALESCE(_pin, ''));
    IF clean_pin = '' THEN RETURN jsonb_build_object('error','pin_required'); END IF;
    IF NOT (
      public.hash_portal_pin(p_id, clean_pin) = pin_hash
      OR public.hash_portal_pin(p_id, COALESCE(_pin, '')) = pin_hash
      OR encode(extensions.digest(clean_pin, 'sha256'), 'hex') = pin_hash
      OR clean_pin = pin_hash
    ) THEN RETURN jsonb_build_object('error','bad_pin'); END IF;
  END IF;

  -- Both sections default OFF: existing links must not start exposing new data.
  show_consents := COALESCE((sections->>'consents')::boolean, false);
  show_balance  := COALESCE((sections->>'balance')::boolean, false);

  IF show_consents THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'id', c.id,
             'template_name', COALESCE(t.name, 'Consent'),
             'status', c.status,
             'created_at', c.created_at
           ) ORDER BY c.created_at DESC), '[]'::jsonb)
      INTO consents
    FROM public.patient_consents c
    LEFT JOIN public.consent_templates t ON t.id = c.template_id
    WHERE c.patient_id = p_id
      AND COALESCE(c.is_deleted, false) = false
      AND COALESCE(c.status, 'pending') NOT IN ('signed','void','cancelled');
  END IF;

  IF show_balance THEN
    SELECT jsonb_build_object(
             'invoiced', COALESCE(SUM(i.amount_base), 0),
             'outstanding', COALESCE(SUM(COALESCE(i.balance_due, 0)), 0),
             'paid', GREATEST(COALESCE(SUM(i.amount_base), 0) - COALESCE(SUM(COALESCE(i.balance_due, 0)), 0), 0),
             'open_count', COUNT(*) FILTER (WHERE COALESCE(i.status,'') <> 'paid')
           )
      INTO balance
    FROM public.invoices i
    WHERE i.patient_id = p_id
      AND COALESCE(i.is_deleted, false) = false
      AND COALESCE(i.type, 'standard') = 'standard';
  END IF;

  RETURN jsonb_build_object(
    'sections', jsonb_build_object('consents', show_consents, 'balance', show_balance),
    'consents', CASE WHEN show_consents THEN COALESCE(consents, '[]'::jsonb) ELSE NULL END,
    'balance', CASE WHEN show_balance THEN balance ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_patient_portal_extras(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_patient_portal_extras(text, text) TO anon, authenticated, service_role;