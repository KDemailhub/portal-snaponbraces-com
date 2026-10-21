CREATE OR REPLACE FUNCTION public.record_invoice_receipt(_invoice_id uuid, _amount numeric, _payment_date date, _payment_method text DEFAULT 'cash', _reference_number text DEFAULT NULL, _notes text DEFAULT NULL, _idempotency_key text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  inv public.invoices%ROWTYPE;
  receipt public.receipts%ROWTYPE;
  total_paid numeric;
  total_credited numeric;
  new_balance numeric;
  new_status text;
  amt numeric := round(_amount, 2);
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  IF amt IS NULL OR amt::text IN ('NaN','Infinity','-Infinity') OR amt <= 0 THEN RAISE EXCEPTION 'Payment amount must be positive and finite' USING ERRCODE='22023'; END IF;
  IF _payment_date IS NULL OR nullif(btrim(_payment_method),'') IS NULL THEN RAISE EXCEPTION 'Payment date and method required' USING ERRCODE='22023'; END IF;
  SELECT * INTO inv FROM public.invoices WHERE id=_invoice_id AND is_deleted IS NOT TRUE FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice unavailable' USING ERRCODE='42501'; END IF;
  IF coalesce(inv.type,'standard') <> 'standard' OR inv.status NOT IN ('draft','sent','partially_paid','overdue','paid') THEN RAISE EXCEPTION 'This document cannot receive payments' USING ERRCODE='22023'; END IF;
  IF coalesce(inv.currency_local,'USD') <> 'USD' AND (inv.exchange_rate IS NULL OR inv.exchange_rate <= 0 OR inv.exchange_rate=1) THEN RAISE EXCEPTION 'Invoice has no valid frozen exchange rate' USING ERRCODE='22023'; END IF;
  IF nullif(btrim(_idempotency_key),'') IS NOT NULL THEN
    SELECT * INTO receipt FROM public.receipts WHERE invoice_id=inv.id AND idempotency_key=_idempotency_key;
    IF FOUND THEN
      IF receipt.is_deleted IS TRUE OR receipt.amount IS DISTINCT FROM amt OR receipt.payment_date IS DISTINCT FROM _payment_date OR receipt.payment_method IS DISTINCT FROM _payment_method OR receipt.reference_number IS DISTINCT FROM _reference_number OR receipt.notes IS DISTINCT FROM _notes THEN
        RAISE EXCEPTION 'Payment retry key belongs to different payment details' USING ERRCODE='22023';
      END IF;
      RETURN jsonb_build_object('receipt',to_jsonb(receipt),'invoice',jsonb_build_object('id',inv.id,'status',inv.status,'balance_due',inv.balance_due,'is_locked',inv.is_locked),'replayed',true);
    END IF;
  END IF;
  INSERT INTO public.receipts(invoice_id,amount,payment_date,payment_method,reference_number,notes,idempotency_key)
    VALUES(inv.id,amt,_payment_date,_payment_method,_reference_number,_notes,nullif(btrim(_idempotency_key),'')) RETURNING * INTO receipt;
  SELECT coalesce(sum(amount),0) INTO total_paid FROM public.receipts WHERE invoice_id=inv.id AND is_deleted IS NOT TRUE;
  SELECT coalesce(sum(abs(amount_usd)),0) INTO total_credited FROM public.invoices WHERE parent_invoice_id=inv.id AND type='credit_note' AND is_deleted IS NOT TRUE;
  new_balance := round(inv.amount_usd-total_paid-total_credited,2);
  -- A receipt is not legal issuance. Drafts remain drafts, even when fully prepaid.
  new_status := CASE WHEN inv.status='draft' THEN 'draft' WHEN new_balance<=0 THEN 'paid' WHEN inv.status='paid' THEN 'paid' ELSE 'partially_paid' END;
  UPDATE public.invoices SET balance_due=new_balance,status=new_status,is_locked=coalesce(inv.is_locked,false) OR new_status='paid',updated_at=now() WHERE id=inv.id RETURNING * INTO inv;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice update denied; payment not saved' USING ERRCODE='42501'; END IF;
  -- Existing receipt/status triggers own events; replay never emits a duplicate.
  RETURN jsonb_build_object('receipt',to_jsonb(receipt),'invoice',jsonb_build_object('id',inv.id,'status',inv.status,'balance_due',inv.balance_due,'is_locked',inv.is_locked),'replayed',false);
END;
$$;
REVOKE ALL ON FUNCTION public.record_invoice_receipt(uuid,numeric,date,text,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_invoice_receipt(uuid,numeric,date,text,text,text,text) TO authenticated;
COMMENT ON FUNCTION public.record_invoice_receipt(uuid,numeric,date,text,text,text,text) IS 'Atomic invoker-RLS payment posting; locks invoice, derives balance from receipts and credit notes, inherits frozen FX, preserves draft issuance and negative credit balances. Existing direct-write policies are unchanged.';