CREATE OR REPLACE FUNCTION public.tg_vendor_order_autoexpense()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_expense_id uuid;
BEGIN
  -- Cost cleared → soft-delete linked expense.
  -- NOTE: public.expenses has no updated_at column; referencing it here made
  -- every "clear the cost" update fail at runtime.
  IF (NEW.cost_amount IS NULL OR NEW.cost_amount = 0) THEN
    IF NEW.expense_id IS NOT NULL THEN
      UPDATE public.expenses
        SET is_deleted = true
        WHERE id = NEW.expense_id;
    END IF;
    RETURN NEW;
  END IF;

  -- Cost set → upsert expense
  IF NEW.expense_id IS NULL THEN
    INSERT INTO public.expenses (
      vendor_name, description, amount, currency, category,
      is_billable, visible_to_client, patient_id, user_id, notes
    ) VALUES (
      NEW.vendor_name,
      'Vendor order: ' || NEW.lot_kind || ' (' || NEW.id::text || ')',
      NEW.cost_amount,
      NEW.cost_currency,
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
      currency = NEW.cost_currency,
      is_billable = NEW.is_billable,
      visible_to_client = NEW.client_visible,
      is_deleted = false
    WHERE id = NEW.expense_id;
  END IF;

  RETURN NEW;
END;
$function$;