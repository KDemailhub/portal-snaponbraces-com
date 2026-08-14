CREATE OR REPLACE FUNCTION public.invoice_transition_selftest()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _id uuid;
  _res jsonb := '[]'::jsonb;
  _locked boolean;
  _bal numeric;
  PROBE_PREFIX text := 'SELFTEST-';
  _msg text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin only';
  END IF;

  -- scratch standard invoice, never referenced by any real record
  INSERT INTO public.invoices (status, type, invoice_number, display_id, patient_name,
                               currency_local, exchange_rate, amount_usd, balance_due, items)
  VALUES ('draft','standard', PROBE_PREFIX || gen_random_uuid()::text, 'SELFTEST','SELFTEST',
          'INR', 1, 100, 100, '[{"description":"probe","qty":1,"rate":100}]'::jsonb)
  RETURNING id INTO _id;

  -- legal: draft -> sent
  BEGIN
    UPDATE public.invoices SET status='sent' WHERE id=_id;
    _res := _res || jsonb_build_object('test','draft->sent (legal)','result','ALLOWED as expected');
  EXCEPTION WHEN others THEN
    _res := _res || jsonb_build_object('test','draft->sent (legal)','result','UNEXPECTED BLOCK: '||SQLERRM);
  END;

  -- legal: editing a sent invoice's items
  BEGIN
    UPDATE public.invoices SET items='[{"description":"probe2","qty":2,"rate":100}]'::jsonb WHERE id=_id;
    _res := _res || jsonb_build_object('test','edit items while sent (legal)','result','ALLOWED as expected');
  EXCEPTION WHEN others THEN
    _res := _res || jsonb_build_object('test','edit items while sent (legal)','result','UNEXPECTED BLOCK: '||SQLERRM);
  END;

  -- illegal: sent -> approved (estimate-only status on a standard invoice)
  BEGIN
    UPDATE public.invoices SET status='approved' WHERE id=_id;
    _res := _res || jsonb_build_object('test','standard sent->approved (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN
    _res := _res || jsonb_build_object('test','standard sent->approved (illegal)','result','BLOCKED as expected');
  END;

  -- legal: payment statement that flips to paid AND rewrites balance_due
  BEGIN
    UPDATE public.invoices SET status='paid', balance_due=0 WHERE id=_id;
    _res := _res || jsonb_build_object('test','record payment sent->paid + balance_due (legal)','result','ALLOWED as expected');
  EXCEPTION WHEN others THEN
    _res := _res || jsonb_build_object('test','record payment sent->paid + balance_due (legal)','result','UNEXPECTED BLOCK: '||SQLERRM);
  END;

  SELECT is_locked INTO _locked FROM public.invoices WHERE id=_id;
  _res := _res || jsonb_build_object('test','auto-lock on entering paid','result',
            CASE WHEN _locked THEN 'is_locked=true as expected' ELSE 'FAIL: still unlocked' END);

  -- illegal: reopening a paid invoice
  BEGIN
    UPDATE public.invoices SET status='sent' WHERE id=_id;
    _res := _res || jsonb_build_object('test','paid->sent reopen (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN
    _res := _res || jsonb_build_object('test','paid->sent reopen (illegal)','result','BLOCKED as expected');
  END;

  -- illegal: editing amounts on a paid invoice
  BEGIN
    UPDATE public.invoices SET items='[{"description":"tampered","qty":9,"rate":999}]'::jsonb WHERE id=_id;
    _res := _res || jsonb_build_object('test','edit items on paid (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN
    _res := _res || jsonb_build_object('test','edit items on paid (illegal)','result','BLOCKED as expected');
  END;

  BEGIN
    UPDATE public.invoices SET tax_data='{"tampered":true}'::jsonb WHERE id=_id;
    _res := _res || jsonb_build_object('test','edit tax_data on paid (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN
    _res := _res || jsonb_build_object('test','edit tax_data on paid (illegal)','result','BLOCKED as expected');
  END;

  -- DELIBERATE: overpayment credit against an already-paid invoice must still work
  BEGIN
    UPDATE public.invoices SET balance_due = -250 WHERE id=_id;
    SELECT balance_due INTO _bal FROM public.invoices WHERE id=_id;
    _res := _res || jsonb_build_object('test','overpayment credit on paid invoice (deliberate)','result',
              'ALLOWED as expected, balance_due='||_bal::text);
  EXCEPTION WHEN others THEN
    _res := _res || jsonb_build_object('test','overpayment credit on paid invoice (deliberate)','result','FAIL BLOCKED: '||SQLERRM);
  END;

  -- legal: admin/credit-note escape hatch
  BEGIN
    PERFORM set_config('app.invoice_override','on', true);
    UPDATE public.invoices SET status='cancelled' WHERE id=_id;
    PERFORM set_config('app.invoice_override','', true);
    _res := _res || jsonb_build_object('test','override bypass paid->cancelled','result','ALLOWED as expected');
  EXCEPTION WHEN others THEN
    PERFORM set_config('app.invoice_override','', true);
    _res := _res || jsonb_build_object('test','override bypass paid->cancelled','result','UNEXPECTED BLOCK: '||SQLERRM);
  END;

  -- estimate path
  INSERT INTO public.invoices (status, type, invoice_number, display_id, patient_name,
                               currency_local, exchange_rate, amount_usd, balance_due, items)
  VALUES ('sent','estimate', PROBE_PREFIX || gen_random_uuid()::text, 'SELFTEST','SELFTEST',
          'INR', 1, 100, 100, '[{"description":"probe","qty":1,"rate":100}]'::jsonb)
  RETURNING id INTO _id;

  BEGIN
    UPDATE public.invoices SET status='approved', items='[{"description":"selected","qty":1,"rate":100}]'::jsonb WHERE id=_id;
    _res := _res || jsonb_build_object('test','estimate sent->approved + items rewrite (legal, estimate-decide path)','result','ALLOWED as expected');
  EXCEPTION WHEN others THEN
    _res := _res || jsonb_build_object('test','estimate sent->approved + items rewrite (legal, estimate-decide path)','result','UNEXPECTED BLOCK: '||SQLERRM);
  END;

  BEGIN
    UPDATE public.invoices SET status='rejected' WHERE id=_id;
    _res := _res || jsonb_build_object('test','approved estimate -> rejected (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN
    _res := _res || jsonb_build_object('test','approved estimate -> rejected (illegal)','result','BLOCKED as expected');
  END;

  -- clean up every scratch row
  PERFORM set_config('app.invoice_override','on', true);
  DELETE FROM public.invoices WHERE invoice_number LIKE PROBE_PREFIX || '%';
  PERFORM set_config('app.invoice_override','', true);

  RETURN jsonb_build_object(
    'ran_at', now(),
    'scratch_rows_remaining', (SELECT count(*) FROM public.invoices WHERE invoice_number LIKE PROBE_PREFIX || '%'),
    'results', _res
  );
END;
$$;

REVOKE ALL ON FUNCTION public.invoice_transition_selftest() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invoice_transition_selftest() TO authenticated;