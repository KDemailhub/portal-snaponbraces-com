CREATE OR REPLACE FUNCTION public.invoices_enforce_transitions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _old text := lower(coalesce(OLD.status, ''));
  _new text := lower(coalesce(NEW.status, ''));
  _type text := lower(coalesce(OLD.type, 'standard'));
  _allowed text[];
  _terminal boolean;
BEGIN
  -- Explicit, auditable escape hatch for credit notes and authorised admin repair.
  IF coalesce(current_setting('app.invoice_override', true), '') = 'on' THEN
    RETURN NEW;
  END IF;

  -- Only the two document types that exist today are governed.
  IF _type NOT IN ('standard', 'estimate') THEN
    RETURN NEW;
  END IF;

  _terminal := CASE
    WHEN _type = 'standard' THEN _old IN ('paid', 'cancelled')
    ELSE _old IN ('approved', 'rejected')
  END;

  -- 1. Status transition table -------------------------------------------
  IF _new IS DISTINCT FROM _old THEN
    _allowed := CASE
      WHEN _type = 'standard' THEN
        CASE _old
          WHEN 'draft'          THEN ARRAY['sent','cancelled']
          WHEN 'sent'           THEN ARRAY['partially_paid','paid','overdue','cancelled']
          WHEN 'partially_paid' THEN ARRAY['paid','overdue','cancelled']
          WHEN 'overdue'        THEN ARRAY['partially_paid','paid','cancelled']
          WHEN 'paid'           THEN ARRAY[]::text[]
          WHEN 'cancelled'      THEN ARRAY[]::text[]
          ELSE NULL
        END
      ELSE
        CASE _old
          WHEN 'draft'    THEN ARRAY['sent','cancelled']
          WHEN 'sent'     THEN ARRAY['approved','rejected','cancelled']
          WHEN 'approved' THEN ARRAY[]::text[]
          WHEN 'rejected' THEN ARRAY[]::text[]
          ELSE NULL
        END
    END;

    IF _allowed IS NULL THEN
      RAISE EXCEPTION 'Unknown % status "%" — cannot validate transition to "%"', _type, _old, _new
        USING ERRCODE = 'check_violation';
    END IF;

    IF NOT (_new = ANY (_allowed)) THEN
      IF _terminal THEN
        RAISE EXCEPTION '% % is final (%). Issue a credit note instead of changing its status.',
          _type, coalesce(OLD.invoice_number, OLD.id::text), _old
          USING ERRCODE = 'check_violation';
      END IF;
      RAISE EXCEPTION 'Illegal % status transition % -> % on %',
        _type, _old, _new, coalesce(OLD.invoice_number, OLD.id::text)
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- 2. Immutability of what determines the amount owed --------------------
  -- Judged on the OLD status, so the same statement that records a payment
  -- and flips status to 'paid' is still permitted.
  -- balance_due is intentionally EXCLUDED: it is derived from the receipt
  -- ledger, and overpayment-as-credit on a paid invoice is deliberate.
  IF _terminal OR (_type = 'standard' AND _old = 'partially_paid') THEN
    IF NEW.items            IS DISTINCT FROM OLD.items
    OR NEW.amount_usd       IS DISTINCT FROM OLD.amount_usd
    OR NEW.amount_base      IS DISTINCT FROM OLD.amount_base
    OR NEW.discount_data    IS DISTINCT FROM OLD.discount_data
    OR NEW.tax_data         IS DISTINCT FROM OLD.tax_data
    OR NEW.exchange_rate    IS DISTINCT FROM OLD.exchange_rate
    OR NEW.currency_local   IS DISTINCT FROM OLD.currency_local
    OR NEW.gst_number       IS DISTINCT FROM OLD.gst_number
    OR NEW.hsn_code         IS DISTINCT FROM OLD.hsn_code
    OR NEW.place_of_supply  IS DISTINCT FROM OLD.place_of_supply
    THEN
      RAISE EXCEPTION 'Cannot change the amount owed on % % (status %). Issue a credit note instead.',
        _type, coalesce(OLD.invoice_number, OLD.id::text), _old
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- 3. Lock on entry to a terminal state ---------------------------------
  IF _new IS DISTINCT FROM _old THEN
    IF (_type = 'standard' AND _new IN ('paid', 'cancelled'))
    OR (_type = 'estimate' AND _new IN ('approved', 'rejected')) THEN
      NEW.is_locked := true;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoices_enforce_transitions ON public.invoices;
CREATE TRIGGER trg_invoices_enforce_transitions
  BEFORE UPDATE ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.invoices_enforce_transitions();