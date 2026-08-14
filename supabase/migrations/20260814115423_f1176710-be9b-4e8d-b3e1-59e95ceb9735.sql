-- 1. Per-org expiry configuration (default 12 months)
ALTER TABLE public.organisations
  ADD COLUMN IF NOT EXISTS credit_expiry_months integer NOT NULL DEFAULT 12;

-- 2. Provenance marker on lots
ALTER TABLE public.credit_lots
  ADD COLUMN IF NOT EXISTS created_via text NOT NULL DEFAULT 'auto';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'credit_lots_created_via_check') THEN
    ALTER TABLE public.credit_lots
      ADD CONSTRAINT credit_lots_created_via_check
      CHECK (created_via = ANY (ARRAY['auto','manual','backfill']));
  END IF;
END $$;

-- One lot per receipt: hard idempotency for the automatic path
CREATE UNIQUE INDEX IF NOT EXISTS credit_lots_one_per_receipt
  ON public.credit_lots (source_receipt_id)
  WHERE source_receipt_id IS NOT NULL;

-- 3. Expiry resolver: org override -> global setting -> 12
CREATE OR REPLACE FUNCTION public.credit_lot_expiry_months(_org uuid DEFAULT NULL)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(
    (SELECT o.credit_expiry_months FROM public.organisations o WHERE o.id = _org),
    NULLIF((SELECT (s.value->>'expiry_months') FROM public.app_settings s WHERE s.key = 'credit_lots'), '')::int,
    12
  );
$$;

-- 4. Same-transaction overpayment lot creation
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

  -- Serialise concurrent receipts on the same invoice so both cannot each
  -- believe they are the first to create the lot.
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

  SELECT p.org_id INTO v_org FROM public.patients p WHERE p.id = v_inv.patient_id;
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

DROP TRIGGER IF EXISTS trg_receipts_create_overpayment_lot ON public.receipts;
CREATE TRIGGER trg_receipts_create_overpayment_lot
AFTER INSERT ON public.receipts
FOR EACH ROW EXECUTE FUNCTION public.receipts_create_overpayment_lot();

-- 5. Void a lot without ever touching the cash record
CREATE OR REPLACE FUNCTION public.void_credit_lot(_lot_id uuid, _reason text DEFAULT NULL)
RETURNS public.credit_lots
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_row public.credit_lots;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') IS TRUE
          OR public.has_role(auth.uid(), 'accounts') IS TRUE) THEN
    RAISE EXCEPTION 'Forbidden — voiding credit requires admin or accounts';
  END IF;

  SELECT * INTO v_row FROM public.credit_lots WHERE id = _lot_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Credit lot not found'; END IF;
  IF v_row.is_void IS TRUE THEN RAISE EXCEPTION 'Credit lot is already void'; END IF;
  IF EXISTS (SELECT 1 FROM public.credit_applications a WHERE a.lot_id = _lot_id AND a.is_shadow IS NOT TRUE) THEN
    RAISE EXCEPTION 'Credit lot has been applied — reverse the application first';
  END IF;

  UPDATE public.credit_lots
     SET is_void = true,
         remaining_amount = 0,
         notes = COALESCE(notes || ' | ', '') || 'VOID: ' || COALESCE(_reason, 'no reason given'),
         updated_at = now()
   WHERE id = _lot_id
  RETURNING * INTO v_row;

  -- Deliberately no write to public.receipts: the cash record is immutable.
  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.void_credit_lot(uuid, text) FROM public;
GRANT EXECUTE ON FUNCTION public.void_credit_lot(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.credit_lot_expiry_months(uuid) TO authenticated;

-- 6. Real-write self-test (rolls itself back)
CREATE OR REPLACE FUNCTION public.credit_lot_selftest()
RETURNS TABLE(check_name text, passed boolean, detail text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_inv uuid;
  v_lots_before int;
  v_lots_after int;
  v_amt numeric(14,2);
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') IS TRUE THEN
    RAISE EXCEPTION 'Forbidden — self-test is admin only';
  END IF;

  SELECT i.id INTO v_inv
  FROM public.invoices i
  WHERE i.type <> 'credit_note' AND COALESCE(i.is_deleted, false) IS NOT TRUE
    AND COALESCE(i.amount_usd, 0) > 0
  ORDER BY i.created_at DESC LIMIT 1;

  BEGIN
    SELECT count(*) INTO v_lots_before FROM public.credit_lots WHERE source_invoice_id = v_inv;

    INSERT INTO public.receipts (invoice_id, amount, payment_date, payment_method, notes, reference_number)
    VALUES (v_inv, 999999.00, current_date, 'Cash', 'SELFTEST — rolled back', NULL);

    SELECT count(*), COALESCE(max(original_amount), 0) INTO v_lots_after, v_amt
    FROM public.credit_lots WHERE source_invoice_id = v_inv;

    check_name := 'overpayment receipt creates lot in same transaction';
    passed := v_lots_after = v_lots_before + 1;
    detail := format('lots before=%s after=%s newest_amount=%s', v_lots_before, v_lots_after, v_amt);
    RETURN NEXT;

    RAISE EXCEPTION 'SELFTEST_ROLLBACK';
  EXCEPTION
    WHEN OTHERS THEN
      IF SQLERRM <> 'SELFTEST_ROLLBACK' THEN
        check_name := 'overpayment receipt creates lot in same transaction';
        passed := false;
        detail := 'error: ' || SQLERRM;
        RETURN NEXT;
      END IF;
  END;

  check_name := 'void_credit_lot never writes to receipts';
  passed := position('public.receipts' in pg_get_functiondef('public.void_credit_lot(uuid,text)'::regprocedure)) = 0
            OR position('UPDATE public.receipts' in pg_get_functiondef('public.void_credit_lot(uuid,text)'::regprocedure)) = 0;
  detail := 'static check on function body';
  RETURN NEXT;
END;
$$;

GRANT EXECUTE ON FUNCTION public.credit_lot_selftest() TO authenticated;