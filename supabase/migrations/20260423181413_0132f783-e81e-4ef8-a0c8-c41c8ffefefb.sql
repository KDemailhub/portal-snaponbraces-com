
CREATE OR REPLACE FUNCTION public.emit_job_stage_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.current_stage IS DISTINCT FROM NEW.current_stage) THEN
    PERFORM public.emit_event(
      'job.stage_changed','production_job', NEW.id, NEW.patient_id,
      jsonb_build_object(
        'old_stage', OLD.current_stage, 'new_stage', NEW.current_stage,
        'treatment_plan_id', NEW.treatment_plan_id, 'phase_id', NEW.phase_id,
        'job_type', NEW.job_type, 'display_id', NEW.display_id
      ), NULL
    );
  END IF;
  RETURN NEW;
END;$$;
DROP TRIGGER IF EXISTS trg_emit_job_stage_changed ON public.production_jobs;
CREATE TRIGGER trg_emit_job_stage_changed
AFTER UPDATE OF current_stage ON public.production_jobs
FOR EACH ROW EXECUTE FUNCTION public.emit_job_stage_changed();

CREATE OR REPLACE FUNCTION public.emit_invoice_paid()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status = 'paid' AND (OLD.status IS DISTINCT FROM NEW.status) THEN
    PERFORM public.emit_event(
      'invoice.paid','invoice', NEW.id, NEW.patient_id,
      jsonb_build_object(
        'invoice_number', NEW.invoice_number, 'amount_usd', NEW.amount_usd,
        'production_job_id', NEW.production_job_id, 'phase_id', NEW.phase_id
      ), NULL
    );
  END IF;
  RETURN NEW;
END;$$;
DROP TRIGGER IF EXISTS trg_emit_invoice_paid ON public.invoices;
CREATE TRIGGER trg_emit_invoice_paid
AFTER UPDATE OF status ON public.invoices
FOR EACH ROW EXECUTE FUNCTION public.emit_invoice_paid();

CREATE OR REPLACE FUNCTION public.emit_appointment_confirmed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status = 'confirmed' AND (OLD.status IS DISTINCT FROM NEW.status) THEN
    PERFORM public.emit_event(
      'appointment.confirmed','appointment', NEW.id, NEW.patient_id,
      jsonb_build_object(
        'appointment_date', NEW.appointment_date, 'start_time', NEW.start_time,
        'provider_id', NEW.provider_id, 'type', NEW.type
      ), NULL
    );
  END IF;
  RETURN NEW;
END;$$;
DROP TRIGGER IF EXISTS trg_emit_appointment_confirmed ON public.appointments;
CREATE TRIGGER trg_emit_appointment_confirmed
AFTER UPDATE OF status ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.emit_appointment_confirmed();

CREATE OR REPLACE FUNCTION public.emit_inventory_low_stock()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.min_stock IS NOT NULL AND NEW.current_stock IS NOT NULL
     AND NEW.current_stock < NEW.min_stock
     AND (OLD.current_stock IS NULL OR OLD.current_stock >= COALESCE(OLD.min_stock, 0)) THEN
    PERFORM public.emit_event(
      'inventory.low_stock','inventory_item', NEW.id, NULL,
      jsonb_build_object(
        'item_name', NEW.name, 'current_stock', NEW.current_stock,
        'min_stock', NEW.min_stock, 'unit', NEW.unit
      ), NULL
    );
  END IF;
  RETURN NEW;
END;$$;
DROP TRIGGER IF EXISTS trg_emit_inventory_low_stock ON public.inventory_items;
CREATE TRIGGER trg_emit_inventory_low_stock
AFTER UPDATE OF current_stock, min_stock ON public.inventory_items
FOR EACH ROW EXECUTE FUNCTION public.emit_inventory_low_stock();

CREATE OR REPLACE FUNCTION public.retry_event(_event_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin only';
  END IF;
  UPDATE public.domain_events
  SET status='pending', attempts=0, next_attempt_at=now(), last_error=NULL
  WHERE id = _event_id;
END;$$;
GRANT EXECUTE ON FUNCTION public.retry_event(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.resolve_event(_event_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin only';
  END IF;
  UPDATE public.domain_events
  SET status='processed', processed_at=now(),
      last_error = COALESCE(last_error,'') || E'\n[manually resolved by admin]'
  WHERE id = _event_id;
END;$$;
GRANT EXECUTE ON FUNCTION public.resolve_event(uuid) TO authenticated;
