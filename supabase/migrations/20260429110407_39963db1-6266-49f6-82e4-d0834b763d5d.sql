-- ===== 1. Bind existing trigger functions to source tables (the real bug) =====
DROP TRIGGER IF EXISTS tg_finding_to_note ON public.clinical_findings;
CREATE TRIGGER tg_finding_to_note
  AFTER INSERT OR UPDATE OF status, finding_description, severity, icd10_codes, tooth_numbers
  ON public.clinical_findings
  FOR EACH ROW EXECUTE FUNCTION public.tg_finding_to_note();

DROP TRIGGER IF EXISTS tg_procedure_to_note ON public.procedure_records;
CREATE TRIGGER tg_procedure_to_note
  AFTER INSERT OR UPDATE OF status, notes
  ON public.procedure_records
  FOR EACH ROW EXECUTE FUNCTION public.tg_procedure_to_note();

DROP TRIGGER IF EXISTS tg_consent_to_note ON public.patient_consents;
CREATE TRIGGER tg_consent_to_note
  AFTER INSERT OR UPDATE OF status
  ON public.patient_consents
  FOR EACH ROW EXECUTE FUNCTION public.tg_consent_to_note();

DROP TRIGGER IF EXISTS tg_invoice_to_note ON public.invoices;
CREATE TRIGGER tg_invoice_to_note
  AFTER INSERT OR UPDATE OF status
  ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.tg_invoice_to_note();

-- ===== 2. Receipt -> ledger =====
CREATE OR REPLACE FUNCTION public.tg_receipt_to_note()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _pid uuid; _inv text;
BEGIN
  SELECT patient_id, COALESCE(invoice_number, display_id, id::text)
    INTO _pid, _inv FROM public.invoices WHERE id = NEW.invoice_id;
  IF _pid IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.patient_notes (patient_id, author_id, source, source_ref_id, body, tags)
  VALUES (
    _pid, auth.uid(), 'receipt', NEW.id,
    'Payment received ₹' || NEW.amount::text
      || COALESCE(' via ' || NEW.payment_method, '')
      || ' for invoice ' || _inv,
    jsonb_build_object('amount', NEW.amount, 'method', NEW.payment_method, 'invoice_id', NEW.invoice_id)
  );
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS tg_receipt_to_note ON public.receipts;
CREATE TRIGGER tg_receipt_to_note
  AFTER INSERT ON public.receipts
  FOR EACH ROW EXECUTE FUNCTION public.tg_receipt_to_note();

-- ===== 3. Plan option auto-execution when all linked procedures complete =====
CREATE OR REPLACE FUNCTION public.tg_plan_option_complete_check()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _opt uuid; _remaining int; _pid uuid;
BEGIN
  _opt := NEW.treatment_option_id;
  IF _opt IS NULL THEN RETURN NEW; END IF;
  IF NEW.status IS DISTINCT FROM 'completed' THEN RETURN NEW; END IF;

  SELECT count(*) INTO _remaining
  FROM public.procedure_records
  WHERE treatment_option_id = _opt
    AND COALESCE(is_deleted, false) = false
    AND COALESCE(status, '') <> 'completed';

  IF _remaining = 0 THEN
    UPDATE public.treatment_plan_options
       SET status = 'executed', updated_at = now()
     WHERE id = _opt AND status <> 'executed'
     RETURNING patient_id INTO _pid;

    IF _pid IS NOT NULL THEN
      INSERT INTO public.patient_notes (patient_id, author_id, source, source_ref_id, body, tags)
      VALUES (_pid, auth.uid(), 'procedure', _opt,
              'Plan option auto-completed (all procedures done)',
              jsonb_build_object('plan_option_id', _opt));

      BEGIN
        PERFORM public.emit_event(
          'treatment_plan_option.executed',
          'treatment_plan_option', _opt, _pid,
          jsonb_build_object('triggered_by_procedure', NEW.id), NULL
        );
      EXCEPTION WHEN OTHERS THEN NULL;
      END;
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS tg_plan_option_complete_check ON public.procedure_records;
CREATE TRIGGER tg_plan_option_complete_check
  AFTER INSERT OR UPDATE OF status
  ON public.procedure_records
  FOR EACH ROW EXECUTE FUNCTION public.tg_plan_option_complete_check();

-- ===== 4. agent_alerts.role_scope validation =====
CREATE OR REPLACE FUNCTION public.tg_agent_alerts_validate_role()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF NEW.role_scope IS NOT NULL AND NEW.role_scope NOT IN
     ('admin','user','lab','clinic','doctor','production','coordinator',
      'dispatch','designer','customer_agent','accounts','sales',
      'receptionist','clinical','patient') THEN
    RAISE EXCEPTION 'invalid role_scope: %', NEW.role_scope;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS tg_agent_alerts_validate_role ON public.agent_alerts;
CREATE TRIGGER tg_agent_alerts_validate_role
  BEFORE INSERT OR UPDATE OF role_scope ON public.agent_alerts
  FOR EACH ROW EXECUTE FUNCTION public.tg_agent_alerts_validate_role();

-- ===== 5. Seed email templates (idempotent) =====
INSERT INTO public.email_templates (event_type, name, subject_template, body_template, is_active, trigger_event)
SELECT * FROM (VALUES
  ('case_request.converted', 'Case Converted',
   'Your case {{patient_name}} has been accepted',
   '<p>Hi {{recipient_name}},</p><p>Your case <strong>{{patient_name}}</strong> has been converted to a project. We will keep you updated as work progresses.</p>',
   true, 'case_request.converted'),
  ('appointment.confirmed', 'Appointment Confirmed',
   'Appointment confirmed for {{appointment_date}}',
   '<p>Hi {{patient_name}},</p><p>Your appointment on <strong>{{appointment_date}}</strong> at {{start_time}} is confirmed.</p>',
   true, 'appointment.confirmed'),
  ('invoice.created', 'New Invoice',
   'Invoice {{invoice_number}} — ₹{{amount}}',
   '<p>Hi {{patient_name}},</p><p>Invoice <strong>{{invoice_number}}</strong> for ₹{{amount}} has been issued. Due {{due_date}}.</p>',
   true, 'invoice.created'),
  ('invoice.paid', 'Payment Received',
   'Payment received — invoice {{invoice_number}}',
   '<p>Hi {{patient_name}},</p><p>We have received your payment of ₹{{amount}} against invoice <strong>{{invoice_number}}</strong>. Thank you.</p>',
   true, 'invoice.paid'),
  ('shipment.dispatched', 'Order Dispatched',
   'Your order has been dispatched',
   '<p>Hi {{patient_name}},</p><p>Your order has been dispatched. Tracking: <strong>{{tracking_number}}</strong> via {{courier_name}}.</p>',
   true, 'shipment.dispatched'),
  ('shipment.delivered', 'Order Delivered',
   'Your order has been delivered',
   '<p>Hi {{patient_name}},</p><p>Your order with tracking <strong>{{tracking_number}}</strong> has been delivered. Please confirm receipt.</p>',
   true, 'shipment.delivered')
) AS v(event_type, name, subject_template, body_template, is_active, trigger_event)
WHERE NOT EXISTS (SELECT 1 FROM public.email_templates t WHERE t.event_type = v.event_type);