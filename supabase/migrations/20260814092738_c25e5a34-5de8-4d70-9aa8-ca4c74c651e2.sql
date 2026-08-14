-- 1. Idempotency key on receipts
ALTER TABLE public.receipts ADD COLUMN IF NOT EXISTS idempotency_key text;
CREATE UNIQUE INDEX IF NOT EXISTS receipts_idempotency_key_uidx
  ON public.receipts (idempotency_key) WHERE idempotency_key IS NOT NULL;

-- 2. Short-window duplicate guard for receipts
CREATE OR REPLACE FUNCTION public.receipts_block_duplicate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _existing uuid;
BEGIN
  IF current_setting('app.duplicate_override', true) = 'on' THEN
    RETURN NEW;
  END IF;

  SELECT r.id INTO _existing
  FROM public.receipts r
  WHERE r.invoice_id = NEW.invoice_id
    AND r.amount = NEW.amount
    AND coalesce(r.payment_method,'') = coalesce(NEW.payment_method,'')
    AND coalesce(r.reference_number,'') = coalesce(NEW.reference_number,'')
    AND coalesce(r.is_deleted, false) = false
    AND r.created_at > now() - interval '120 seconds'
  LIMIT 1;

  IF _existing IS NOT NULL THEN
    RAISE EXCEPTION 'duplicate_receipt: an identical payment (%, %, ref %) was recorded moments ago (receipt %). Refresh before retrying.',
      NEW.amount, coalesce(NEW.payment_method,'-'), coalesce(NEW.reference_number,'-'), _existing
      USING ERRCODE = 'unique_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_receipts_block_duplicate ON public.receipts;
CREATE TRIGGER trg_receipts_block_duplicate
  BEFORE INSERT ON public.receipts
  FOR EACH ROW EXECUTE FUNCTION public.receipts_block_duplicate();

-- 3. Short-window duplicate guard for expenses
CREATE OR REPLACE FUNCTION public.expenses_block_duplicate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _existing uuid;
BEGIN
  IF current_setting('app.duplicate_override', true) = 'on' THEN
    RETURN NEW;
  END IF;

  SELECT e.id INTO _existing
  FROM public.expenses e
  WHERE coalesce(e.invoice_id::text,'-') = coalesce(NEW.invoice_id::text,'-')
    AND e.amount = NEW.amount
    AND coalesce(e.description,'') = coalesce(NEW.description,'')
    AND coalesce(e.vendor_name,'') = coalesce(NEW.vendor_name,'')
    AND coalesce(e.is_deleted, false) = false
    AND e.created_at > now() - interval '120 seconds'
  LIMIT 1;

  IF _existing IS NOT NULL THEN
    RAISE EXCEPTION 'duplicate_expense: an identical expense (%, %) was recorded moments ago (expense %).',
      NEW.amount, coalesce(NEW.description,'-'), _existing
      USING ERRCODE = 'unique_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_expenses_block_duplicate ON public.expenses;
CREATE TRIGGER trg_expenses_block_duplicate
  BEFORE INSERT ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.expenses_block_duplicate();

-- 4. Short-window duplicate guard for stock movements
CREATE OR REPLACE FUNCTION public.inventory_tx_block_duplicate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _existing uuid;
BEGIN
  IF current_setting('app.duplicate_override', true) = 'on' THEN
    RETURN NEW;
  END IF;

  SELECT t.id INTO _existing
  FROM public.inventory_transactions t
  WHERE t.item_id = NEW.item_id
    AND t.qty = NEW.qty
    AND coalesce(t.transaction_type,'') = coalesce(NEW.transaction_type,'')
    AND coalesce(t.job_id::text,'-') = coalesce(NEW.job_id::text,'-')
    AND t.created_at > now() - interval '30 seconds'
  LIMIT 1;

  IF _existing IS NOT NULL THEN
    RAISE EXCEPTION 'duplicate_inventory_tx: an identical stock movement (item %, qty %, %) was recorded moments ago (%).',
      NEW.item_id, NEW.qty, coalesce(NEW.transaction_type,'-'), _existing
      USING ERRCODE = 'unique_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_inventory_tx_block_duplicate ON public.inventory_transactions;
CREATE TRIGGER trg_inventory_tx_block_duplicate
  BEFORE INSERT ON public.inventory_transactions
  FOR EACH ROW EXECUTE FUNCTION public.inventory_tx_block_duplicate();

-- 5. Standing reconciliation rule: amount + credits - receipts - balance_due = 0
CREATE OR REPLACE FUNCTION public.invoice_reconciliation_report()
RETURNS TABLE(
  invoice_id uuid,
  invoice_number text,
  status text,
  amount numeric,
  credits numeric,
  receipts numeric,
  balance_due numeric,
  drift numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH r AS (
    SELECT rc.invoice_id, sum(rc.amount) amt
    FROM public.receipts rc
    WHERE coalesce(rc.is_deleted, false) = false
    GROUP BY 1
  ), c AS (
    SELECT cn.parent_invoice_id, sum(abs(cn.amount_usd)) amt
    FROM public.invoices cn
    WHERE cn.type = 'credit_note' AND cn.is_deleted = false
    GROUP BY 1
  )
  SELECT i.id,
         i.invoice_number,
         i.status,
         round(i.amount_usd::numeric, 2),
         round(coalesce(c.amt, 0)::numeric, 2),
         round(coalesce(r.amt, 0)::numeric, 2),
         round(i.balance_due::numeric, 2),
         round((i.amount_usd - coalesce(c.amt, 0) - coalesce(r.amt, 0) - i.balance_due)::numeric, 2)
  FROM public.invoices i
  LEFT JOIN r ON r.invoice_id = i.id
  LEFT JOIN c ON c.parent_invoice_id = i.id
  WHERE i.is_deleted = false
    AND i.type <> 'credit_note'
    AND round((i.amount_usd - coalesce(c.amt, 0) - coalesce(r.amt, 0) - i.balance_due)::numeric, 2) <> 0
  ORDER BY abs(round((i.amount_usd - coalesce(c.amt, 0) - coalesce(r.amt, 0) - i.balance_due)::numeric, 2)) DESC;
$$;

REVOKE ALL ON FUNCTION public.invoice_reconciliation_report() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invoice_reconciliation_report() TO authenticated, service_role;