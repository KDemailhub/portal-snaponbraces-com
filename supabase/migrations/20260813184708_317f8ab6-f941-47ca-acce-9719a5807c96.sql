-- The credit guard must be able to draw down the lot it just validated even when
-- the person applying the credit only has permission to add the application row.
CREATE OR REPLACE FUNCTION public.credit_application_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE lot public.credit_lots;
BEGIN
  SELECT * INTO lot FROM public.credit_lots WHERE id = NEW.lot_id FOR UPDATE;
  IF lot IS NULL THEN
    RAISE EXCEPTION 'credit_lot_missing';
  END IF;
  IF lot.is_void THEN
    RAISE EXCEPTION 'credit_lot_void: this credit lot has been voided';
  END IF;
  IF lot.expires_at IS NOT NULL AND lot.expires_at < now() THEN
    RAISE EXCEPTION 'credit_lot_expired: this credit expired on %', lot.expires_at::date;
  END IF;
  IF NEW.invoice_id IS NOT NULL AND lot.source_invoice_id IS NOT NULL AND NEW.invoice_id = lot.source_invoice_id THEN
    RAISE EXCEPTION 'credit_cycle_blocked: a credit cannot be applied to the invoice that created it';
  END IF;
  IF NEW.amount > lot.remaining_amount THEN
    RAISE EXCEPTION 'credit_over_apply: % exceeds the % remaining on this credit lot', NEW.amount, lot.remaining_amount;
  END IF;
  UPDATE public.credit_lots
     SET remaining_amount = remaining_amount - NEW.amount, updated_at = now()
   WHERE id = NEW.lot_id;
  RETURN NEW;
END; $$;

REVOKE EXECUTE ON FUNCTION public.credit_application_guard() FROM PUBLIC, anon;