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
           round(coalesce(i.balance_due, 0)::numeric, 2) AS balance_due
    FROM public.invoices i
    LEFT JOIN r ON r.iid = i.id
    LEFT JOIN c ON c.iid = i.id
    WHERE coalesce(i.is_deleted, false) = false
      AND i.type <> 'credit_note'
  ), calc AS (
    -- Surplus is recorded two ways in live data: as a negative balance_due, or
    -- with balance_due floored at 0.00. Only the floored style needs the
    -- surplus added back, otherwise it is counted twice.
    SELECT b.*,
           greatest(0, round(b.receipts + b.credits - b.amount, 2)) AS overpaid,
           round(b.amount - b.credits - b.receipts - b.balance_due, 2) AS raw_drift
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
         round(calc.raw_drift + CASE WHEN calc.balance_due >= 0 THEN calc.overpaid ELSE 0 END, 2) AS drift
  FROM calc
  WHERE round(calc.raw_drift + CASE WHEN calc.balance_due >= 0 THEN calc.overpaid ELSE 0 END, 2) <> 0
  ORDER BY abs(round(calc.raw_drift + CASE WHEN calc.balance_due >= 0 THEN calc.overpaid ELSE 0 END, 2)) DESC;
END;
$function$;