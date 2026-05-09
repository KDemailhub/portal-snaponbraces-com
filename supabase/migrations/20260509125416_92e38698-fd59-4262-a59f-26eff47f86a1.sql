-- 1. Optional inventory link on case_request_items
ALTER TABLE public.case_request_items
  ADD COLUMN IF NOT EXISTS inventory_item_id uuid REFERENCES public.inventory_items(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_case_request_items_inventory
  ON public.case_request_items(inventory_item_id)
  WHERE inventory_item_id IS NOT NULL;

-- 2. Replace draft-invoice trigger function: fire on status OR terminal stage,
--    populate line items from case_request_items.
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

  -- Idempotency: skip if any non-deleted invoice already references this job.
  SELECT id INTO v_existing
    FROM public.invoices
   WHERE production_job_id = NEW.id
     AND COALESCE(is_deleted, false) = false
   LIMIT 1;
  IF v_existing IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT p.id, p.name, p.clinic_name, p.lab_name, p.company_name,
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

  -- Build items array from case_request_items if available.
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

  -- Fallback stub line if nothing linked.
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

-- 3. Inventory consumption trigger: post `use` transactions when a job
--    transitions into a completed/dispatched state.
CREATE OR REPLACE FUNCTION public.auto_consume_inventory_on_job_completion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_completed boolean;
  v_was_done  boolean;
  v_row       RECORD;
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

  IF NEW.case_request_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Skip if we've already posted a use transaction for this job.
  IF EXISTS (SELECT 1 FROM public.inventory_transactions WHERE job_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  FOR v_row IN
    SELECT cri.inventory_item_id, cri.qty, cri.item_name
      FROM public.case_request_items cri
     WHERE cri.case_request_id = NEW.case_request_id
       AND cri.inventory_item_id IS NOT NULL
       AND cri.qty > 0
  LOOP
    INSERT INTO public.inventory_transactions (item_id, job_id, qty, transaction_type, notes, created_by)
    VALUES (v_row.inventory_item_id, NEW.id, v_row.qty, 'use',
            'Auto: job ' || COALESCE(NEW.display_id, NEW.id::text) || ' completion',
            NEW.created_by);

    UPDATE public.inventory_items
       SET current_stock = COALESCE(current_stock, 0) - v_row.qty
     WHERE id = v_row.inventory_item_id;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_consume_inventory_on_job_complete ON public.production_jobs;
CREATE TRIGGER trg_auto_consume_inventory_on_job_complete
AFTER INSERT OR UPDATE OF status, current_stage ON public.production_jobs
FOR EACH ROW
EXECUTE FUNCTION public.auto_consume_inventory_on_job_completion();

-- Make sure the invoice trigger also reacts to current_stage changes, not only status.
DROP TRIGGER IF EXISTS trg_auto_invoice_on_job_complete ON public.production_jobs;
CREATE TRIGGER trg_auto_invoice_on_job_complete
AFTER INSERT OR UPDATE OF status, current_stage ON public.production_jobs
FOR EACH ROW
EXECUTE FUNCTION public.auto_create_invoice_on_job_completion();
