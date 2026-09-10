-- 1. Admin-runnable self-tests -------------------------------------------------

CREATE OR REPLACE FUNCTION public.access_parity_probe()
RETURNS TABLE(kind text, user_id uuid, patient_id uuid, module text, action text, resource text, granted boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'access_parity_probe is restricted to platform admins';
  END IF;

  RETURN QUERY
  SELECT 'project'::text, u.id, pt.id, NULL::text, NULL::text, NULL::text,
         public.can_access_patient(u.id, pt.id)
  FROM auth.users u CROSS JOIN public.patients pt
  UNION ALL
  SELECT 'permission'::text, u.id, NULL::uuid, p.module, p.action, coalesce(p.resource,''),
         public.has_permission(u.id, p.module, p.action, p.resource)
  FROM auth.users u CROSS JOIN public.permissions p;
END;
$$;

REVOKE ALL ON FUNCTION public.access_parity_probe() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.access_parity_probe() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.receipt_duplicate_selftest()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _invoice_id uuid;
  _first_id uuid := gen_random_uuid();
  _second_rejected boolean := false;
  _error text;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'receipt_duplicate_selftest is restricted to platform admins';
  END IF;

  SELECT i.id INTO _invoice_id
  FROM public.invoices i
  WHERE coalesce(i.is_deleted, false) = false
  ORDER BY i.created_at
  LIMIT 1;

  IF _invoice_id IS NULL THEN
    RETURN jsonb_build_object('passed', false, 'reason', 'no invoice available');
  END IF;

  BEGIN
    INSERT INTO public.receipts
      (id, invoice_id, amount, payment_date, payment_method, reference_number, notes, idempotency_key)
    VALUES
      (_first_id, _invoice_id, 987654.32, current_date, 'selftest', NULL,
       'receipt duplicate guard self-test; removed before return', gen_random_uuid()::text);

    BEGIN
      INSERT INTO public.receipts
        (invoice_id, amount, payment_date, payment_method, reference_number, notes, idempotency_key)
      VALUES
        (_invoice_id, 987654.32, current_date, 'selftest', NULL,
         'receipt duplicate guard self-test; must be rejected', gen_random_uuid()::text);
    EXCEPTION WHEN unique_violation THEN
      _second_rejected := true;
      GET STACKED DIAGNOSTICS _error = MESSAGE_TEXT;
    END;

    DELETE FROM public.receipts WHERE id = _first_id;
  EXCEPTION WHEN OTHERS THEN
    DELETE FROM public.receipts WHERE id = _first_id;
    RAISE;
  END;

  RETURN jsonb_build_object(
    'passed', _second_rejected,
    'first_inserted', true,
    'second_rejected', _second_rejected,
    'reference_number', NULL,
    'error', _error,
    'residue_count', (SELECT count(*) FROM public.receipts WHERE id = _first_id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.receipt_duplicate_selftest() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.receipt_duplicate_selftest() TO authenticated, service_role;

-- 2. Plan finalisation notification vocabulary --------------------------------

UPDATE public.event_reactions
SET description = 'RETIRED: pointed at event key plan_finalized, which no trigger emits. '
                  || 'Finalisation is served by notify_plan_option_executed (treatment_plan_option.executed) '
                  || 'plus the client-side plan_finalized notification template.',
    updated_at = now()
WHERE name = 'notify_plan_finalized';

UPDATE public.event_reactions
SET config = config
      || jsonb_build_object(
           'email_patient', true,
           'email_external', true,
           'email_template', 'plan-published'
         ),
    updated_at = now()
WHERE name = 'notify_plan_option_executed';