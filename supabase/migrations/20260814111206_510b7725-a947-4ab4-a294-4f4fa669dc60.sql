CREATE OR REPLACE FUNCTION public.receipts_block_duplicate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _existing uuid;
  _guard_key bigint;
BEGIN
  IF current_setting('app.duplicate_override', true) = 'on' THEN
    RETURN NEW;
  END IF;

  -- Serialize attempts with the same business fingerprint. A plain SELECT is
  -- race-prone: concurrent inserts cannot see each other's uncommitted rows.
  _guard_key := hashtextextended(
    NEW.invoice_id::text || '|' || NEW.amount::text || '|' ||
    coalesce(NEW.payment_method, '') || '|' || coalesce(NEW.reference_number, ''),
    0
  );
  PERFORM pg_advisory_xact_lock(_guard_key);

  SELECT r.id INTO _existing
  FROM public.receipts r
  WHERE r.invoice_id = NEW.invoice_id
    AND r.amount = NEW.amount
    AND coalesce(r.payment_method, '') = coalesce(NEW.payment_method, '')
    AND coalesce(r.reference_number, '') = coalesce(NEW.reference_number, '')
    AND coalesce(r.is_deleted, false) = false
    AND r.created_at > clock_timestamp() - interval '120 seconds'
  LIMIT 1;

  IF _existing IS NOT NULL THEN
    RAISE EXCEPTION 'duplicate_receipt: an identical payment (%, %, ref %) was recorded moments ago (receipt %). Refresh before retrying.',
      NEW.amount, coalesce(NEW.payment_method, '-'), coalesce(NEW.reference_number, '-'), _existing
      USING ERRCODE = 'unique_violation';
  END IF;

  RETURN NEW;
END;
$$;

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

REVOKE ALL ON FUNCTION public.receipt_duplicate_selftest() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.receipt_duplicate_selftest() TO service_role;