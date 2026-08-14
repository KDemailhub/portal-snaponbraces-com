REVOKE ALL ON FUNCTION public.bill_procedures(uuid, uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.unbilled_procedures_register(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bill_procedures_selftest() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bill_procedures(uuid, uuid[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.unbilled_procedures_register(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bill_procedures_selftest() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bill_procedures_selftest()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _pid uuid;
  _prid uuid;
  _ent uuid;
  _inv uuid;
  _run1 jsonb;
  _run2 jsonb;
  _lines int;
  _rebill_blocked boolean := false;
  _attribution_enforced boolean := false;
  _other uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin only' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT id INTO _ent FROM public.settings_entities
   WHERE COALESCE(is_deleted, false) = false ORDER BY created_at LIMIT 1;

  INSERT INTO public.patients (patient_name, user_id)
  VALUES ('ZZ selftest bridge', auth.uid())
  RETURNING id INTO _pid;

  -- failing-first: completing without a performer must be refused
  BEGIN
    INSERT INTO public.procedure_records (patient_id, procedure_name, status, fee, completed_at)
    VALUES (_pid, 'ZZ selftest no-performer', 'completed', 1, now());
  EXCEPTION WHEN check_violation THEN
    _attribution_enforced := true;
  END;

  INSERT INTO public.procedure_records
    (patient_id, procedure_name, status, fee, completed_at, completed_by, provider_id,
     performed_by_entity_id, billing_status)
  VALUES (_pid, 'ZZ selftest procedure', 'completed', 42, now(), auth.uid(), auth.uid(),
          _ent, 'unbilled')
  RETURNING id INTO _prid;

  _run1 := public.bill_procedures(_pid, NULL);
  _run2 := public.bill_procedures(_pid, NULL);  -- retry: must bill nothing

  _inv := (_run1->>'invoice_id')::uuid;
  SELECT jsonb_array_length(items) INTO _lines FROM public.invoices WHERE id = _inv;

  INSERT INTO public.invoices (user_id, patient_id, patient_name, status, type, amount_usd, balance_due)
  VALUES (auth.uid(), _pid, 'ZZ selftest bridge', 'draft', 'standard', 0, 0)
  RETURNING id INTO _other;
  BEGIN
    UPDATE public.procedure_records SET invoice_id = _other WHERE id = _prid;
  EXCEPTION WHEN check_violation THEN
    _rebill_blocked := true;
  END;

  DELETE FROM public.procedure_records WHERE patient_id = _pid;
  DELETE FROM public.receipts WHERE invoice_id IN (SELECT id FROM public.invoices WHERE patient_id = _pid);
  DELETE FROM public.invoices WHERE patient_id = _pid;
  DELETE FROM public.domain_events WHERE patient_id = _pid;
  DELETE FROM public.patients WHERE id = _pid;

  RETURN jsonb_build_object(
    'attribution_enforced', _attribution_enforced,
    'run1_billed', _run1->'billed',
    'run1_amount', _run1->'amount_added',
    'run2_billed', _run2->'billed',
    'run2_reason', _run2->>'reason',
    'invoice_line_count', _lines,
    'rebill_blocked', _rebill_blocked,
    'pass', _attribution_enforced
            AND (_run1->>'billed')::int = 1
            AND (_run2->>'billed')::int = 0
            AND _lines = 1
            AND _rebill_blocked
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bill_procedures_selftest() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bill_procedures_selftest() TO authenticated, service_role;