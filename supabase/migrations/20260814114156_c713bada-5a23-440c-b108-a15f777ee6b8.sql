-- Item 0: teach the reconciliation report about overpayment.
-- Overpayment-as-credit is a deliberate, supported state, so it must not be
-- reported as unaccounted money. Genuine drift = money that cannot be explained
-- by amount, credit notes, receipts, balance due AND surplus.

DROP FUNCTION IF EXISTS public.invoice_reconciliation_report();

CREATE OR REPLACE FUNCTION public.invoice_reconciliation_report()
RETURNS TABLE(
  invoice_id uuid,
  invoice_number text,
  status text,
  amount numeric,
  credits numeric,
  receipts numeric,
  balance_due numeric,
  overpaid numeric,
  drift numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') IS TRUE THEN
    RAISE EXCEPTION 'Forbidden — invoice reconciliation is admin only';
  END IF;

  RETURN QUERY
  WITH r AS (
    SELECT rc.invoice_id AS iid, sum(rc.amount) AS amt
    FROM public.receipts rc
    WHERE coalesce(rc.is_deleted, false) = false
    GROUP BY 1
  ), c AS (
    SELECT cn.parent_invoice_id AS iid, sum(abs(cn.amount_usd)) AS amt
    FROM public.invoices cn
    WHERE cn.type = 'credit_note' AND coalesce(cn.is_deleted, false) = false
    GROUP BY 1
  ), b AS (
    SELECT i.id,
           i.invoice_number,
           i.status,
           round(i.amount_usd::numeric, 2) AS amount,
           round(coalesce(c.amt, 0)::numeric, 2) AS credits,
           round(coalesce(r.amt, 0)::numeric, 2) AS receipts,
           round(i.balance_due::numeric, 2) AS balance_due
    FROM public.invoices i
    LEFT JOIN r ON r.iid = i.id
    LEFT JOIN c ON c.iid = i.id
    WHERE coalesce(i.is_deleted, false) = false
      AND i.type <> 'credit_note'
  ), calc AS (
    SELECT b.*,
           greatest(0, round(b.receipts + b.credits - b.amount, 2)) AS overpaid
    FROM b
  )
  SELECT calc.id,
         calc.invoice_number,
         calc.status,
         calc.amount,
         calc.credits,
         calc.receipts,
         calc.balance_due,
         calc.overpaid,
         round(calc.amount - calc.credits - calc.receipts - calc.balance_due + calc.overpaid, 2) AS drift
  FROM calc
  WHERE round(calc.amount - calc.credits - calc.receipts - calc.balance_due + calc.overpaid, 2) <> 0
  ORDER BY abs(round(calc.amount - calc.credits - calc.receipts - calc.balance_due + calc.overpaid, 2)) DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.invoice_reconciliation_report() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.invoice_reconciliation_report() TO authenticated;
GRANT EXECUTE ON FUNCTION public.invoice_reconciliation_report() TO service_role;

-- Surplus is now visible on its own, so an overpaid client's money is never silent.
CREATE OR REPLACE FUNCTION public.invoice_overpayment_report()
RETURNS TABLE(
  invoice_id uuid,
  invoice_number text,
  status text,
  patient_id uuid,
  amount numeric,
  credits numeric,
  receipts numeric,
  overpaid numeric,
  last_receipt_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') IS TRUE THEN
    RAISE EXCEPTION 'Forbidden — overpayment report is admin only';
  END IF;

  RETURN QUERY
  WITH r AS (
    SELECT rc.invoice_id AS iid, sum(rc.amount) AS amt, max(rc.created_at) AS last_at
    FROM public.receipts rc
    WHERE coalesce(rc.is_deleted, false) = false
    GROUP BY 1
  ), c AS (
    SELECT cn.parent_invoice_id AS iid, sum(abs(cn.amount_usd)) AS amt
    FROM public.invoices cn
    WHERE cn.type = 'credit_note' AND coalesce(cn.is_deleted, false) = false
    GROUP BY 1
  ), calc AS (
    SELECT i.id,
           i.invoice_number,
           i.status,
           i.patient_id,
           round(i.amount_usd::numeric, 2) AS amount,
           round(coalesce(c.amt, 0)::numeric, 2) AS credits,
           round(coalesce(r.amt, 0)::numeric, 2) AS receipts,
           r.last_at,
           greatest(0, round(coalesce(r.amt, 0) + coalesce(c.amt, 0) - i.amount_usd, 2)) AS overpaid
    FROM public.invoices i
    LEFT JOIN r ON r.iid = i.id
    LEFT JOIN c ON c.iid = i.id
    WHERE coalesce(i.is_deleted, false) = false
      AND i.type <> 'credit_note'
  )
  SELECT calc.id, calc.invoice_number, calc.status, calc.patient_id,
         calc.amount, calc.credits, calc.receipts, calc.overpaid, calc.last_at
  FROM calc
  WHERE calc.overpaid > 0
  ORDER BY calc.overpaid DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.invoice_overpayment_report() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.invoice_overpayment_report() TO authenticated;
GRANT EXECUTE ON FUNCTION public.invoice_overpayment_report() TO service_role;