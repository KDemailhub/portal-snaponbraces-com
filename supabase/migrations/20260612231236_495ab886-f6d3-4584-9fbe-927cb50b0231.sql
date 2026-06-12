CREATE OR REPLACE FUNCTION public.tg_invoice_emit_billing_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _event_type text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    _event_type := 'invoice.created';
  ELSIF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
    _event_type := CASE
      WHEN NEW.status = 'sent' THEN 'invoice.sent'
      WHEN NEW.status = 'paid' THEN 'invoice.paid'
      WHEN NEW.status = 'cancelled' THEN 'invoice.cancelled'
      ELSE 'invoice.updated'
    END;
  ELSE
    RETURN NEW;
  END IF;

  PERFORM public.emit_event(
    _event_type,
    'invoice',
    NEW.id,
    NEW.patient_id,
    jsonb_build_object(
      'invoice_number', COALESCE(NEW.invoice_number, NEW.display_id, NEW.id::text),
      'status', NEW.status,
      'previous_status', CASE WHEN TG_OP = 'UPDATE' THEN OLD.status ELSE NULL END,
      'new_status', NEW.status,
      'total', COALESCE(NEW.amount_usd, NEW.amount_base, 0),
      'balance_due', COALESCE(NEW.balance_due, 0),
      'patient_name', NEW.patient_name
    ),
    NULL
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tg_invoice_emit_billing_event ON public.invoices;
CREATE TRIGGER tg_invoice_emit_billing_event
  AFTER INSERT OR UPDATE OF status
  ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.tg_invoice_emit_billing_event();

CREATE OR REPLACE FUNCTION public.tg_receipt_emit_billing_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _invoice record;
BEGIN
  SELECT id, patient_id, invoice_number, display_id, patient_name
    INTO _invoice
  FROM public.invoices
  WHERE id = NEW.invoice_id;

  IF _invoice.id IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM public.emit_event(
    'receipt.recorded',
    'invoice',
    NEW.invoice_id,
    _invoice.patient_id,
    jsonb_build_object(
      'receipt_id', NEW.id,
      'amount', NEW.amount,
      'payment_method', NEW.payment_method,
      'invoice_number', COALESCE(_invoice.invoice_number, _invoice.display_id, NEW.invoice_id::text),
      'patient_name', _invoice.patient_name
    ),
    NULL
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tg_receipt_emit_billing_event ON public.receipts;
CREATE TRIGGER tg_receipt_emit_billing_event
  AFTER INSERT
  ON public.receipts
  FOR EACH ROW
  EXECUTE FUNCTION public.tg_receipt_emit_billing_event();