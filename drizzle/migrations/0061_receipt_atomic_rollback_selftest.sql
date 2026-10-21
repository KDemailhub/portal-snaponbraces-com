CREATE OR REPLACE FUNCTION public.receipt_posting_selftest(_atomic boolean DEFAULT true) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE
  inv_id uuid := gen_random_uuid(); fx_id uuid := gen_random_uuid(); credit_id uuid := gen_random_uuid();
  result jsonb; again jsonb; failures text[] := '{}'; n integer; before_count integer; after_count integer; amount numeric; state text;
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(),'admin') IS NOT TRUE THEN RAISE EXCEPTION 'Admin required' USING ERRCODE='42501'; END IF;
  BEGIN
    INSERT INTO public.invoices(id,user_id,patient_name,invoice_number,status,type,amount_usd,balance_due,currency_local,exchange_rate,items)
    VALUES(inv_id,auth.uid(),'ZZ Receipt rollback proof','ZZ-RCP-'||inv_id::text,'draft','standard',30,30,'USD',1,'[{"description":"Proof","qty":1,"rate":30}]');
    IF _atomic THEN
      result := public.record_invoice_receipt(inv_id,5,CURRENT_DATE,'cash','proof-partial',NULL,'proof-'||inv_id::text);
    ELSE
      INSERT INTO public.receipts(invoice_id,amount,payment_date,payment_method,reference_number) VALUES(inv_id,5,CURRENT_DATE,'cash','legacy-proof');
      BEGIN
        UPDATE public.invoices SET balance_due=25,status='partially_paid' WHERE id=inv_id;
      EXCEPTION WHEN check_violation THEN NULL;
      END;
    END IF;
    SELECT balance_due,status INTO amount,state FROM public.invoices WHERE id=inv_id;
    IF amount IS DISTINCT FROM 25 OR state IS DISTINCT FROM 'draft' THEN failures:=array_append(failures,'$30 draft plus $5 receipt must persist $25 and remain draft'); END IF;
    IF _atomic THEN
      again:=public.record_invoice_receipt(inv_id,5,CURRENT_DATE,'cash','proof-partial',NULL,'proof-'||inv_id::text);
      SELECT count(*) INTO n FROM public.receipts WHERE invoice_id=inv_id;
      IF n<>1 OR (again->>'replayed')::boolean IS NOT TRUE THEN failures:=array_append(failures,'Retry must return one receipt'); END IF;
      BEGIN
        PERFORM public.record_invoice_receipt(inv_id,6,CURRENT_DATE,'cash','proof-partial',NULL,'proof-'||inv_id::text);
        failures:=array_append(failures,'Changed retry must fail');
      EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
      SELECT count(*) INTO before_count FROM public.receipts WHERE invoice_id=inv_id;
      BEGIN
        PERFORM public.record_invoice_receipt(inv_id,0,CURRENT_DATE,'cash');
        failures:=array_append(failures,'Zero payment must fail');
      EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
      SELECT count(*) INTO after_count FROM public.receipts WHERE invoice_id=inv_id;
      IF before_count<>after_count THEN failures:=array_append(failures,'Failed posting left a receipt'); END IF;
      result:=public.record_invoice_receipt(inv_id,25,CURRENT_DATE,'cash','proof-settle',NULL,'settle-'||inv_id::text);
      IF (result->'invoice'->>'balance_due')::numeric IS DISTINCT FROM 0 OR result->'invoice'->>'status' IS DISTINCT FROM 'draft' THEN failures:=array_append(failures,'Fully prepaid draft must not issue'); END IF;
      result:=public.record_invoice_receipt(inv_id,2,CURRENT_DATE,'cash','proof-surplus',NULL,'surplus-'||inv_id::text);
      IF (result->'invoice'->>'balance_due')::numeric IS DISTINCT FROM -2 THEN failures:=array_append(failures,'Overpayment must preserve negative $2 balance'); END IF;
      INSERT INTO public.invoices(id,user_id,patient_name,invoice_number,status,type,amount_usd,balance_due,currency_local,exchange_rate,items,merchant_details,place_of_supply_country)
      VALUES(fx_id,auth.uid(),'ZZ FX rollback proof','ZZ-FX-'||fx_id::text,'sent','standard',12900,12900,'KES',129,'[{"description":"Proof","qty":1,"rate":12900}]','{"name":"ZZ Proof Issuer","address":"Test only"}','Kenya');
      result:=public.record_invoice_receipt(fx_id,6450,CURRENT_DATE,'cash','proof-fx',NULL,'fx-'||fx_id::text);
      IF (result->'receipt'->>'amount_base')::numeric IS DISTINCT FROM 50 OR (result->'receipt'->>'fx_rate')::numeric IS DISTINCT FROM 129 OR (result->'invoice'->>'balance_due')::numeric IS DISTINCT FROM 6450 OR result->'invoice'->>'status' IS DISTINCT FROM 'partially_paid' THEN failures:=array_append(failures,'6450 KES at frozen 129 must equal $50 and leave 6450 partially paid'); END IF;
      result:=public.record_invoice_receipt(fx_id,6450,CURRENT_DATE,'cash','proof-fx-settle',NULL,'fxsettle-'||fx_id::text);
      IF result->'invoice'->>'status' IS DISTINCT FROM 'paid' OR (result->'invoice'->>'is_locked')::boolean IS NOT TRUE THEN failures:=array_append(failures,'Issued exact payment must become paid and locked'); END IF;
      INSERT INTO public.invoices(id,user_id,patient_name,invoice_number,status,type,amount_usd,balance_due,items,merchant_details,place_of_supply_country)
      VALUES(credit_id,auth.uid(),'ZZ Credit rollback proof','ZZ-CR-'||credit_id::text,'sent','standard',100,100,'[{"description":"Proof","qty":1,"rate":100}]','{"name":"ZZ Proof Issuer","address":"Test only"}','United States');
      PERFORM public.issue_credit_note(credit_id,20,'Rollback proof');
      result:=public.record_invoice_receipt(credit_id,30,CURRENT_DATE,'cash','proof-credit',NULL,'credit-'||credit_id::text);
      IF (result->'invoice'->>'balance_due')::numeric IS DISTINCT FROM 50 THEN failures:=array_append(failures,'$100 less $20 credit and $30 payment must leave $50'); END IF;
      -- A caller-side transaction failure rolls back receipt, invoice and trigger effects together.
      SELECT count(*) INTO before_count FROM public.receipts WHERE invoice_id=credit_id;
      BEGIN
        PERFORM public.record_invoice_receipt(credit_id,7,CURRENT_DATE,'cash','proof-rollback',NULL,'rollback-'||credit_id::text);
        RAISE EXCEPTION 'proof_forced_abort' USING ERRCODE='P0002';
      EXCEPTION WHEN no_data_found THEN NULL; END;
      SELECT count(*) INTO after_count FROM public.receipts WHERE invoice_id=credit_id;
      SELECT balance_due INTO amount FROM public.invoices WHERE id=credit_id;
      IF before_count<>after_count OR amount IS DISTINCT FROM 50 THEN failures:=array_append(failures,'Aborted transaction must restore receipt count and balance'); END IF;
    END IF;
    RAISE EXCEPTION 'proof_rollback' USING ERRCODE='P0002';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  RETURN jsonb_build_object('passed',cardinality(failures)=0,'failures',to_jsonb(failures),'rolled_back',true,'atomic',_atomic);
END;
$$;
REVOKE ALL ON FUNCTION public.receipt_posting_selftest(boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.receipt_posting_selftest(boolean) TO authenticated;