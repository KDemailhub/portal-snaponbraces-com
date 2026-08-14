CREATE OR REPLACE FUNCTION public.receipts_create_overpayment_lot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_inv        public.invoices%ROWTYPE;
  v_receipts   numeric(14,2);
  v_credits    numeric(14,2);
  v_surplus    numeric(14,2);
  v_lotted     numeric(14,2);
  v_delta      numeric(14,2);
  v_org        uuid;
  v_months     integer;
BEGIN
  SELECT * INTO v_inv FROM public.invoices WHERE id = NEW.invoice_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF v_inv.type = 'credit_note' THEN RETURN NEW; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('credit_lot:' || NEW.invoice_id::text, 0));

  SELECT COALESCE(sum(r.amount), 0)::numeric(14,2) INTO v_receipts
  FROM public.receipts r
  WHERE r.invoice_id = NEW.invoice_id AND COALESCE(r.is_deleted, false) IS NOT TRUE;

  SELECT COALESCE(sum(abs(cn.amount_usd)), 0)::numeric(14,2) INTO v_credits
  FROM public.invoices cn
  WHERE cn.parent_invoice_id = NEW.invoice_id
    AND cn.type = 'credit_note'
    AND COALESCE(cn.is_deleted, false) IS NOT TRUE;

  v_surplus := round(v_receipts + v_credits - COALESCE(v_inv.amount_usd, 0)::numeric, 2);
  IF v_surplus IS NULL OR v_surplus <= 0 THEN RETURN NEW; END IF;

  SELECT COALESCE(sum(l.original_amount), 0)::numeric(14,2) INTO v_lotted
  FROM public.credit_lots l
  WHERE l.source_invoice_id = NEW.invoice_id
    AND l.source = 'overpayment'
    AND l.is_void IS NOT TRUE;

  v_delta := round(v_surplus - v_lotted, 2);
  IF v_delta <= 0 THEN RETURN NEW; END IF;

  -- Organisation follows the project's identity links (clinic, then lab, then company).
  SELECT se.org_id INTO v_org
  FROM public.patients p
  LEFT JOIN public.settings_entities se
         ON se.id = COALESCE(p.clinic_id, p.lab_id, p.company_id)
  WHERE p.id = v_inv.patient_id;

  v_months := public.credit_lot_expiry_months(v_org);

  INSERT INTO public.credit_lots (
    org_id, patient_id, source, original_amount, remaining_amount, currency,
    source_invoice_id, source_receipt_id, issued_at, expires_at,
    refundable_to_cash, created_via, notes, created_by
  ) VALUES (
    v_org, v_inv.patient_id, 'overpayment', v_delta, v_delta,
    COALESCE(v_inv.currency_local, 'INR'),
    NEW.invoice_id, NEW.id, COALESCE(NEW.payment_date::timestamptz, now()),
    now() + (v_months || ' months')::interval,
    false, 'auto',
    'Auto-created from overpayment on ' || COALESCE(v_inv.invoice_number, NEW.invoice_id::text),
    NEW.created_by
  )
  ON CONFLICT (source_receipt_id) WHERE source_receipt_id IS NOT NULL DO NOTHING;

  RETURN NEW;
END;
$$;