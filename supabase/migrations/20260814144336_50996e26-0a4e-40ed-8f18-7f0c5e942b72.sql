-- Access parity snapshot BEFORE
SELECT public.access_parity_take('pre_item1c');

DROP FUNCTION IF EXISTS public.step4_gate_probe();

-- 1. Reversible audit log ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invoice_lock_backfill (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  invoice_number text,
  batch text NOT NULL,
  previous_is_locked boolean NOT NULL,
  amount_usd numeric,
  balance_due numeric,
  receipt_count integer,
  receipts_sum numeric,
  locked_at timestamptz NOT NULL DEFAULT now(),
  reverted_at timestamptz,
  reverted_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.invoice_lock_backfill TO authenticated;
GRANT ALL ON public.invoice_lock_backfill TO service_role;
ALTER TABLE public.invoice_lock_backfill ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read invoice lock backfill" ON public.invoice_lock_backfill
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

DROP TRIGGER IF EXISTS update_invoice_lock_backfill_updated_at ON public.invoice_lock_backfill;
CREATE TRIGGER update_invoice_lock_backfill_updated_at
  BEFORE UPDATE ON public.invoice_lock_backfill
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2. The backfill itself ----------------------------------------------------
-- Only settled paid standard invoices: zero balance, at least one live
-- receipt, receipts exactly matching the invoiced amount. Anything odd is
-- deliberately left unlocked so it can still be corrected normally.
WITH candidate AS (
  SELECT i.id, i.invoice_number, i.amount_usd, i.balance_due,
         (SELECT count(*) FROM public.receipts r
           WHERE r.invoice_id = i.id AND coalesce(r.is_deleted,false) = false) AS rc,
         coalesce((SELECT sum(r.amount) FROM public.receipts r
           WHERE r.invoice_id = i.id AND coalesce(r.is_deleted,false) = false), 0) AS rsum
  FROM public.invoices i
  WHERE i.is_deleted = false
    AND lower(coalesce(i.type,'standard')) = 'standard'
    AND lower(i.status) = 'paid'
    AND i.is_locked = false
), eligible AS (
  SELECT * FROM candidate
  WHERE coalesce(balance_due, 0) = 0
    AND amount_usd IS NOT NULL
    AND rc > 0
    AND round(rsum, 2) = round(amount_usd, 2)
), logged AS (
  INSERT INTO public.invoice_lock_backfill
    (invoice_id, invoice_number, batch, previous_is_locked, amount_usd, balance_due, receipt_count, receipts_sum)
  SELECT id, invoice_number, 'item1c', false, amount_usd, balance_due, rc, rsum FROM eligible
  RETURNING invoice_id
)
UPDATE public.invoices i
   SET is_locked = true, updated_at = now()
 WHERE i.id IN (SELECT invoice_id FROM logged);

-- 3. Reversal ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revert_invoice_lock_backfill(_batch text DEFAULT 'item1c', _invoice_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _n integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'lock_backfill_forbidden: admin only' USING ERRCODE = 'check_violation';
  END IF;

  WITH target AS (
    SELECT b.id, b.invoice_id, b.previous_is_locked
    FROM public.invoice_lock_backfill b
    WHERE b.batch = _batch
      AND b.reverted_at IS NULL
      AND (_invoice_id IS NULL OR b.invoice_id = _invoice_id)
  ), restored AS (
    UPDATE public.invoices i
       SET is_locked = t.previous_is_locked, updated_at = now()
      FROM target t
     WHERE i.id = t.invoice_id
    RETURNING i.id
  )
  UPDATE public.invoice_lock_backfill b
     SET reverted_at = now(), reverted_by = auth.uid()
   WHERE b.id IN (SELECT id FROM target);

  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN jsonb_build_object('batch', _batch, 'reverted', _n);
END;
$$;

REVOKE ALL ON FUNCTION public.revert_invoice_lock_backfill(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revert_invoice_lock_backfill(text, uuid) TO authenticated;

-- 4. Proof that the credit-note path still works on a backfilled-locked doc.
CREATE OR REPLACE FUNCTION public.lock_backfill_selftest()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  inv public.invoices;
  res jsonb;
  out_json jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'selftest_forbidden: admin only' USING ERRCODE = 'check_violation';
  END IF;

  SELECT i.* INTO inv
  FROM public.invoices i
  JOIN public.invoice_lock_backfill b ON b.invoice_id = i.id AND b.batch = 'item1c'
  WHERE i.is_locked = true AND i.is_deleted = false
  ORDER BY i.amount_usd ASC
  LIMIT 1;

  IF inv.id IS NULL THEN
    RETURN jsonb_build_object('pass', false, 'reason', 'no backfilled-locked invoice found');
  END IF;

  res := public.issue_credit_note(inv.id, 1.00, 'lock backfill selftest — rolled back');

  out_json := jsonb_build_object(
    'pass', (res ->> 'credit_note_number') IS NOT NULL,
    'target_invoice', inv.invoice_number,
    'target_was_locked', inv.is_locked,
    'credit_note_number', res ->> 'credit_note_number',
    'invoice_status_after', res ->> 'invoice_status',
    'invoice_balance_after', res ->> 'invoice_balance_due'
  );

  -- Leave no trace: this is a proof, not a real correction.
  RAISE EXCEPTION 'SELFTEST_ROLLBACK %', out_json::text;
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'SELFTEST_ROLLBACK %' THEN
    RETURN replace(SQLERRM, 'SELFTEST_ROLLBACK ', '')::jsonb;
  END IF;
  RETURN jsonb_build_object('pass', false, 'error', SQLERRM);
END;
$$;

REVOKE ALL ON FUNCTION public.lock_backfill_selftest() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lock_backfill_selftest() TO authenticated;

-- Access parity snapshot AFTER
SELECT public.access_parity_take('post_item1c');