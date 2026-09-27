CREATE OR REPLACE FUNCTION public.fx_freeze_selftest()
RETURNS TABLE(check_name text, passed boolean, detail text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  uid uuid;
  iid uuid;
  eid uuid;
  rid uuid;
  got numeric;
BEGIN
  SELECT user_id INTO uid FROM public.profiles WHERE user_id IS NOT NULL LIMIT 1;
  IF uid IS NULL THEN
    RETURN QUERY SELECT 'fixture_available', false, 'No profile available for transactional test';
    RETURN;
  END IF;

  BEGIN
    INSERT INTO public.invoices(user_id, patient_name, status, type, amount_usd, currency_local, exchange_rate, fx_source)
    VALUES(uid, 'FX SELFTEST', 'draft', 'standard', 12900, 'KES', 129, 'selftest custom') RETURNING id INTO iid;
    SELECT amount_base INTO got FROM public.invoices WHERE id=iid;
    RETURN QUERY SELECT 'invoice_base_frozen', got = 100, '12900 KES / 129 = ' || got::text || ' USD';

    INSERT INTO public.receipts(invoice_id, amount, payment_date, payment_method)
    VALUES(iid, 6450, current_date, 'cash') RETURNING id INTO rid;
    SELECT amount_base INTO got FROM public.receipts WHERE id=rid;
    RETURN QUERY SELECT 'receipt_inherits_invoice_fx', got = 50, '6450 KES / 129 = ' || got::text || ' USD';

    INSERT INTO public.expenses(vendor_name, description, amount, currency, base_currency, fx_rate, fx_source, category, user_id)
    VALUES('FX SELFTEST', 'FX SELFTEST', 2580, 'KES', 'USD', 129, 'selftest custom', 'general', uid) RETURNING id INTO eid;
    SELECT amount_base INTO got FROM public.expenses WHERE id=eid;
    RETURN QUERY SELECT 'expense_base_frozen', got = 20, '2580 KES / 129 = ' || got::text || ' USD';

    DELETE FROM public.receipts WHERE id=rid;
    DELETE FROM public.expenses WHERE id=eid;
    DELETE FROM public.invoices WHERE id=iid;
  EXCEPTION WHEN OTHERS THEN
    RETURN QUERY SELECT 'fx_selftest_execution', false, SQLERRM;
  END;
END;
$function$;

REVOKE ALL ON FUNCTION public.fx_freeze_selftest() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fx_freeze_selftest() TO service_role;