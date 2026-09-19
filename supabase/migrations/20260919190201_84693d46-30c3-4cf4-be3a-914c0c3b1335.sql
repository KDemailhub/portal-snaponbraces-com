alter table public.shipments
  add column if not exists cost_base_currency text not null default 'USD',
  add column if not exists cost_fx_rate numeric;

create or replace function public.tg_shipment_autoexpense()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
DECLARE
  v_expense_id uuid;
  v_base text := COALESCE(NEW.cost_base_currency, 'USD');
  v_cur  text := COALESCE(NEW.cost_currency, v_base);
  v_fx   numeric;
BEGIN
  IF (NEW.shipping_cost IS NULL OR NEW.shipping_cost = 0) THEN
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
      RAISE EXCEPTION 'Shipping cost in % needs an exchange rate against % before it can be saved',
        v_cur, v_base
        USING ERRCODE = '22023';
    END IF;
  END IF;

  IF NEW.expense_id IS NULL THEN
    INSERT INTO public.expenses (
      vendor_name, description, amount, currency, base_currency, fx_rate, category,
      is_billable, visible_to_client, patient_id, user_id, notes
    ) VALUES (
      COALESCE(NEW.courier_name, 'Shipping'),
      'Shipment ' || COALESCE(NEW.tracking_number, NEW.id::text),
      NEW.shipping_cost,
      v_cur,
      v_base,
      v_fx,
      'shipping',
      NEW.is_billable,
      NEW.client_visible,
      NEW.patient_id,
      COALESCE(NEW.created_by, auth.uid()),
      NEW.notes
    )
    RETURNING id INTO v_expense_id;
    NEW.expense_id := v_expense_id;
  ELSE
    UPDATE public.expenses SET
      vendor_name = COALESCE(NEW.courier_name, 'Shipping'),
      amount = NEW.shipping_cost,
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