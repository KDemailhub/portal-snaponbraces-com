
-- 1) Fix auto_create_invoice_on_job_completion: use patients.patient_name (column was wrongly referenced as p.name).
CREATE OR REPLACE FUNCTION public.auto_create_invoice_on_job_completion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_patient    RECORD;
  v_existing   uuid;
  v_uid        uuid;
  v_items      jsonb := '[]'::jsonb;
  v_total      numeric := 0;
  v_completed  boolean;
  v_was_done   boolean;
BEGIN
  v_completed := COALESCE(NEW.status, '') = 'completed'
              OR COALESCE(NEW.current_stage, '') IN ('completed','dispatched','delivered');

  IF NOT v_completed THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_was_done := COALESCE(OLD.status,'') = 'completed'
               OR COALESCE(OLD.current_stage,'') IN ('completed','dispatched','delivered');
    IF v_was_done THEN
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.patient_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT id INTO v_existing
    FROM public.invoices
   WHERE production_job_id = NEW.id
     AND COALESCE(is_deleted, false) = false
   LIMIT 1;
  IF v_existing IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT p.id, p.patient_name AS name, p.clinic_name, p.lab_name, p.company_name,
         p.user_id, p.primary_user_id
    INTO v_patient
    FROM public.patients p
   WHERE p.id = NEW.patient_id;

  IF v_patient.id IS NULL THEN
    RETURN NEW;
  END IF;

  v_uid := COALESCE(NEW.created_by, v_patient.primary_user_id, v_patient.user_id);
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.case_request_id IS NOT NULL THEN
    SELECT
      COALESCE(jsonb_agg(jsonb_build_object(
        'description', cri.item_name
                       || COALESCE(' (' || cri.item_code || ')', ''),
        'quantity',   cri.qty,
        'unit_price', cri.rate,
        'amount',     ROUND((cri.qty * cri.rate)::numeric, 2),
        'case_request_item_id', cri.id
      ) ORDER BY cri.sort_order), '[]'::jsonb),
      COALESCE(SUM(cri.qty * cri.rate), 0)
    INTO v_items, v_total
    FROM public.case_request_items cri
    WHERE cri.case_request_id = NEW.case_request_id;
  END IF;

  IF jsonb_array_length(v_items) = 0 THEN
    v_items := jsonb_build_array(jsonb_build_object(
      'description', 'Production: ' || COALESCE(NEW.job_type, 'Job')
                     || COALESCE(' (' || NEW.display_id || ')', ''),
      'quantity', 1,
      'unit_price', 0,
      'amount', 0
    ));
    v_total := 0;
  END IF;

  INSERT INTO public.invoices (
    user_id, patient_id, patient_name, status, amount_usd, balance_due,
    type, items, client_details, production_job_id,
    case_request_id, phase_id, primary_user_id
  ) VALUES (
    v_uid,
    v_patient.id,
    v_patient.name,
    'draft',
    v_total,
    v_total,
    'standard',
    v_items,
    jsonb_build_object(
      'name', v_patient.name,
      'clinic_name', v_patient.clinic_name,
      'lab_name', v_patient.lab_name,
      'company_name', v_patient.company_name
    ),
    NEW.id,
    NEW.case_request_id,
    NEW.phase_id,
    v_patient.primary_user_id
  );

  RETURN NEW;
END;
$$;

-- 2) Invert currency-conversion direction.
--    Stored exchange_rate / fx_rate now means: 1 USD = N local currency.
--    Therefore base amount (USD) = local amount / rate.

-- 2a) Backfill existing rows: rates < 1 look like the OLD "1 local = X USD" direction (e.g. INR 0.012)
--     and need to be inverted. Rates >= 1 are already in the new direction or USD.
UPDATE public.invoices
   SET exchange_rate = ROUND((1.0 / exchange_rate)::numeric, 6)
 WHERE currency_local IS NOT NULL
   AND currency_local <> 'USD'
   AND exchange_rate IS NOT NULL
   AND exchange_rate > 0
   AND exchange_rate < 1;

UPDATE public.expenses
   SET fx_rate = ROUND((1.0 / fx_rate)::numeric, 6)
 WHERE currency IS NOT NULL
   AND currency <> COALESCE(base_currency, 'USD')
   AND fx_rate IS NOT NULL
   AND fx_rate > 0
   AND fx_rate < 1;

UPDATE public.receipts r
   SET fx_rate = ROUND((1.0 / r.fx_rate)::numeric, 6)
  FROM public.invoices i
 WHERE r.invoice_id = i.id
   AND COALESCE(i.currency_local,'USD') <> 'USD'
   AND r.fx_rate IS NOT NULL
   AND r.fx_rate > 0
   AND r.fx_rate < 1;

-- 2b) Recompute frozen base snapshots with the inverted formula.
UPDATE public.invoices
   SET amount_base = CASE
     WHEN COALESCE(currency_local,'USD') = 'USD' OR COALESCE(exchange_rate, 0) <= 0
       THEN COALESCE(amount_usd, 0)
     ELSE ROUND((COALESCE(amount_usd, 0) / exchange_rate)::numeric, 2)
   END;

UPDATE public.expenses
   SET amount_base = CASE
     WHEN COALESCE(currency, base_currency, 'USD') = COALESCE(base_currency, 'USD')
          OR COALESCE(fx_rate, 0) <= 0
       THEN COALESCE(amount, 0)
     ELSE ROUND((COALESCE(amount, 0) / fx_rate)::numeric, 2)
   END;

UPDATE public.receipts
   SET amount_base = CASE
     WHEN COALESCE(fx_rate, 0) <= 0 OR COALESCE(currency_local,'USD') = 'USD'
       THEN COALESCE(amount, 0)
     ELSE ROUND((COALESCE(amount, 0) / fx_rate)::numeric, 2)
   END;

-- 2c) Replace freeze triggers with the inverted formula (1 USD = N local).
CREATE OR REPLACE FUNCTION public.invoices_freeze_fx()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.currency_local IS NULL THEN
    NEW.currency_local := 'USD';
  END IF;
  IF NEW.currency_local = 'USD' THEN
    NEW.exchange_rate := 1;
  ELSIF NEW.exchange_rate IS NULL OR NEW.exchange_rate <= 0 THEN
    NEW.exchange_rate := 1;
  END IF;
  -- amount_usd column actually stores local-currency total.
  -- Base (USD) snapshot = local / (1 USD = N local) rate.
  IF NEW.currency_local = 'USD' OR NEW.exchange_rate = 1 THEN
    NEW.amount_base := COALESCE(NEW.amount_usd, 0);
  ELSE
    NEW.amount_base := ROUND((COALESCE(NEW.amount_usd, 0) / NEW.exchange_rate)::numeric, 2);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.receipts_inherit_fx()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  inv_currency text;
  inv_rate     numeric;
BEGIN
  SELECT currency_local, exchange_rate
    INTO inv_currency, inv_rate
    FROM public.invoices
   WHERE id = NEW.invoice_id;

  NEW.currency_local := COALESCE(inv_currency, 'USD');
  NEW.fx_rate        := COALESCE(inv_rate, 1);
  IF NEW.currency_local = 'USD' OR NEW.fx_rate = 1 OR NEW.fx_rate <= 0 THEN
    NEW.amount_base := COALESCE(NEW.amount, 0);
  ELSE
    NEW.amount_base := ROUND((COALESCE(NEW.amount, 0) / NEW.fx_rate)::numeric, 2);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.expenses_freeze_fx()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.currency IS NULL THEN NEW.currency := 'USD'; END IF;
  IF NEW.base_currency IS NULL THEN NEW.base_currency := 'USD'; END IF;
  IF NEW.currency = NEW.base_currency THEN
    NEW.fx_rate := 1;
  ELSIF NEW.fx_rate IS NULL OR NEW.fx_rate <= 0 THEN
    NEW.fx_rate := 1;
  END IF;
  -- Base snapshot = local / (1 base = N local) rate.
  IF NEW.currency = NEW.base_currency OR NEW.fx_rate = 1 THEN
    NEW.amount_base := COALESCE(NEW.amount, 0);
  ELSE
    NEW.amount_base := ROUND((COALESCE(NEW.amount, 0) / NEW.fx_rate)::numeric, 2);
  END IF;
  RETURN NEW;
END;
$$;
