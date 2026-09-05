ALTER TABLE public.vendor_orders
  ADD COLUMN IF NOT EXISTS cost_fx_rate numeric(14,6),
  ADD COLUMN IF NOT EXISTS cost_base_currency text NOT NULL DEFAULT 'USD';

-- Expenses: refuse a foreign-currency amount with no real frozen rate.
CREATE OR REPLACE FUNCTION public.expenses_freeze_fx()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.currency IS NULL THEN NEW.currency := 'USD'; END IF;
  IF NEW.base_currency IS NULL THEN NEW.base_currency := 'USD'; END IF;

  IF NEW.currency = NEW.base_currency THEN
    NEW.fx_rate := 1;
    NEW.amount_base := COALESCE(NEW.amount, 0);
    RETURN NEW;
  END IF;

  -- Foreign currency: a rate must be supplied explicitly and frozen on the row.
  -- Falling back to 1 here is what booked rupee spend as dollars.
  IF NEW.fx_rate IS NULL OR NEW.fx_rate <= 0 OR NEW.fx_rate = 1 THEN
    RAISE EXCEPTION 'Expense in % against base % needs an exchange rate (1 % = N %); refusing to record it at 1:1',
      NEW.currency, NEW.base_currency, NEW.base_currency, NEW.currency
      USING ERRCODE = '22023';
  END IF;

  NEW.amount_base := ROUND((COALESCE(NEW.amount, 0) / NEW.fx_rate)::numeric, 2);
  RETURN NEW;
END;
$function$;

-- Vendor order → expense: carry the frozen rate through.
CREATE OR REPLACE FUNCTION public.tg_vendor_order_autoexpense()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_expense_id uuid;
  v_base text := COALESCE(NEW.cost_base_currency, 'USD');
  v_cur  text := COALESCE(NEW.cost_currency, v_base);
  v_fx   numeric;
BEGIN
  -- Cost cleared → soft-delete linked expense.
  -- public.expenses has no last-changed column; referencing one made every
  -- "clear the cost" update fail at runtime.
  IF (NEW.cost_amount IS NULL OR NEW.cost_amount = 0) THEN
    IF NEW.expense_id IS NOT NULL THEN
      UPDATE public.expenses SET is_deleted = true WHERE id = NEW.expense_id;
    END IF;
    RETURN NEW;
  END IF;

  IF v_cur = v_base THEN
    v_fx := 1;
  ELSE
    v_fx := NEW.cost_fx_rate;
    IF v_fx IS NULL OR v_fx <= 0 OR v_fx = 1 THEN
      RAISE EXCEPTION 'Vendor cost in % needs an exchange rate against % before it can be saved',
        v_cur, v_base
        USING ERRCODE = '22023';
    END IF;
  END IF;

  IF NEW.expense_id IS NULL THEN
    INSERT INTO public.expenses (
      vendor_name, description, amount, currency, base_currency, fx_rate, category,
      is_billable, visible_to_client, patient_id, user_id, notes
    ) VALUES (
      NEW.vendor_name,
      'Vendor order: ' || NEW.lot_kind || ' (' || NEW.id::text || ')',
      NEW.cost_amount,
      v_cur,
      v_base,
      v_fx,
      'production_outsource',
      NEW.is_billable,
      NEW.client_visible,
      NEW.patient_id,
      COALESCE(NEW.created_by, auth.uid()),
      NEW.manual_status_notes
    )
    RETURNING id INTO v_expense_id;
    NEW.expense_id := v_expense_id;
  ELSE
    UPDATE public.expenses SET
      vendor_name = NEW.vendor_name,
      amount = NEW.cost_amount,
      currency = v_cur,
      base_currency = v_base,
      fx_rate = v_fx,
      is_billable = NEW.is_billable,
      visible_to_client = NEW.client_visible,
      is_deleted = false
    WHERE id = NEW.expense_id;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_vendor_order_autoexpense ON public.vendor_orders;
CREATE TRIGGER trg_vendor_order_autoexpense
  BEFORE INSERT OR UPDATE OF cost_amount, cost_currency, cost_fx_rate, cost_base_currency, is_billable, client_visible, vendor_name
  ON public.vendor_orders
  FOR EACH ROW EXECUTE FUNCTION public.tg_vendor_order_autoexpense();