-- 1. Reversal entry (append-only correction; the duplicate row stays intact)
INSERT INTO public.receipts (invoice_id, amount, payment_date, payment_method, reference_number, notes)
SELECT r.invoice_id, -20.00, CURRENT_DATE, r.payment_method, '46546161-REV',
       'REVERSAL of duplicate payment receipt 326fb007-442f-4305-8319-1f5fc428bec1 '
       || '(created 154 microseconds after 5a30d125/b4d6bb2f by an unguarded double-submit on Record Payment). '
       || 'Original entry retained for audit; this entry cancels its financial effect.'
FROM public.receipts r
WHERE r.id = '326fb007-442f-4305-8319-1f5fc428bec1';

-- 2. Re-derive balance_due so the invoice reconciles to 0.00 drift.
--    Overpayment stays negative (credit) by design; not clamped.
DO $$
DECLARE _id uuid; _bal numeric;
BEGIN
  SET LOCAL app.invoice_override = 'on';
  SELECT i.id INTO _id FROM public.invoices i WHERE i.invoice_number = 'INV-2026-0027';
  SELECT round((i.amount_usd
        - coalesce((SELECT sum(abs(cn.amount_usd)) FROM public.invoices cn
                    WHERE cn.parent_invoice_id = i.id AND cn.type = 'credit_note' AND cn.is_deleted = false), 0)
        - coalesce((SELECT sum(rc.amount) FROM public.receipts rc
                    WHERE rc.invoice_id = i.id AND coalesce(rc.is_deleted, false) = false), 0))::numeric, 2)
    INTO _bal
  FROM public.invoices i WHERE i.id = _id;
  UPDATE public.invoices SET balance_due = _bal, updated_at = now() WHERE id = _id;
END $$;