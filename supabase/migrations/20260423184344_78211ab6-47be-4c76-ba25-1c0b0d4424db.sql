
-- ============================================================
-- Phase 4: Expand event bus coverage + retire pulse-monitor duplication
-- ============================================================

-- 1. case_request.submitted (emitted on insert with is_submitted=true OR on update transition)
CREATE OR REPLACE FUNCTION public.emit_case_request_submitted()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND COALESCE(NEW.is_submitted,false) = true)
     OR (TG_OP = 'UPDATE' AND COALESCE(OLD.is_submitted,false) = false AND COALESCE(NEW.is_submitted,false) = true) THEN
    PERFORM emit_event(
      'case_request.submitted', 'case_request', NEW.id, NEW.patient_id,
      jsonb_build_object('display_id', NEW.display_id, 'patient_name', NEW.patient_name,
                         'request_type', NEW.request_type, 'user_id', NEW.user_id)
    );
  END IF;
  RETURN NEW;
END$$;

DROP TRIGGER IF EXISTS trg_emit_case_request_submitted ON public.case_requests;
CREATE TRIGGER trg_emit_case_request_submitted
  AFTER INSERT OR UPDATE OF is_submitted ON public.case_requests
  FOR EACH ROW EXECUTE FUNCTION public.emit_case_request_submitted();

-- 2. case_request.converted
CREATE OR REPLACE FUNCTION public.emit_case_request_converted()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.converted_at IS NULL AND NEW.converted_at IS NOT NULL THEN
    PERFORM emit_event(
      'case_request.converted', 'case_request', NEW.id, NEW.patient_id,
      jsonb_build_object('display_id', NEW.display_id, 'patient_name', NEW.patient_name)
    );
  END IF;
  RETURN NEW;
END$$;

DROP TRIGGER IF EXISTS trg_emit_case_request_converted ON public.case_requests;
CREATE TRIGGER trg_emit_case_request_converted
  AFTER UPDATE OF converted_at ON public.case_requests
  FOR EACH ROW EXECUTE FUNCTION public.emit_case_request_converted();

-- 3. consent.signed (patient_consents.signed_at goes NOT NULL)
CREATE OR REPLACE FUNCTION public.emit_consent_signed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.signed_at IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND OLD.signed_at IS NULL AND NEW.signed_at IS NOT NULL) THEN
    PERFORM emit_event(
      'consent.signed', 'patient_consent', NEW.id, NEW.patient_id,
      jsonb_build_object('template_id', NEW.template_id, 'procedure_id', NEW.procedure_id,
                         'treatment_option_id', NEW.treatment_option_id)
    );
  END IF;
  RETURN NEW;
END$$;

DROP TRIGGER IF EXISTS trg_emit_consent_signed ON public.patient_consents;
CREATE TRIGGER trg_emit_consent_signed
  AFTER INSERT OR UPDATE OF signed_at ON public.patient_consents
  FOR EACH ROW EXECUTE FUNCTION public.emit_consent_signed();

-- 4. clinical_finding.created
CREATE OR REPLACE FUNCTION public.emit_clinical_finding_created()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM emit_event(
    'clinical_finding.created', 'clinical_finding', NEW.id, NEW.patient_id,
    jsonb_build_object('provider_id', NEW.provider_id, 'severity', NEW.severity,
                       'tooth_numbers', NEW.tooth_numbers, 'icd10_codes', NEW.icd10_codes)
  );
  RETURN NEW;
END$$;

DROP TRIGGER IF EXISTS trg_emit_clinical_finding_created ON public.clinical_findings;
CREATE TRIGGER trg_emit_clinical_finding_created
  AFTER INSERT ON public.clinical_findings
  FOR EACH ROW EXECUTE FUNCTION public.emit_clinical_finding_created();

-- 5. appointment.cancelled / appointment.no_show — single trigger, branched event_type
CREATE OR REPLACE FUNCTION public.emit_appointment_status_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    IF NEW.status = 'cancelled' THEN
      PERFORM emit_event('appointment.cancelled','appointment',NEW.id,NEW.patient_id,
        jsonb_build_object('provider_id',NEW.provider_id,'appointment_date',NEW.appointment_date,'start_time',NEW.start_time));
    ELSIF NEW.status = 'no_show' THEN
      PERFORM emit_event('appointment.no_show','appointment',NEW.id,NEW.patient_id,
        jsonb_build_object('provider_id',NEW.provider_id,'appointment_date',NEW.appointment_date,'start_time',NEW.start_time));
    END IF;
  END IF;
  RETURN NEW;
END$$;

DROP TRIGGER IF EXISTS trg_emit_appointment_status_change ON public.appointments;
CREATE TRIGGER trg_emit_appointment_status_change
  AFTER UPDATE OF status ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.emit_appointment_status_change();

-- 6. shipment.created / shipment.delivered
CREATE OR REPLACE FUNCTION public.emit_shipment_lifecycle()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM emit_event('shipment.created','shipment',NEW.id,NULL,
      jsonb_build_object('courier_name',NEW.courier_name,'tracking_number',NEW.tracking_number,
                         'job_ids',NEW.job_ids,'recipient_name',NEW.recipient_name));
  ELSIF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'delivered' THEN
    PERFORM emit_event('shipment.delivered','shipment',NEW.id,NULL,
      jsonb_build_object('courier_name',NEW.courier_name,'tracking_number',NEW.tracking_number,
                         'job_ids',NEW.job_ids,'delivery_date',NEW.delivery_date));
  END IF;
  RETURN NEW;
END$$;

DROP TRIGGER IF EXISTS trg_emit_shipment_lifecycle ON public.shipments;
CREATE TRIGGER trg_emit_shipment_lifecycle
  AFTER INSERT OR UPDATE OF status ON public.shipments
  FOR EACH ROW EXECUTE FUNCTION public.emit_shipment_lifecycle();

-- ============================================================
-- 7. Seed reactions for the new event types (idempotent)
-- ============================================================
INSERT INTO public.event_reactions (event_type, name, handler, condition, config, description, is_active, run_order) VALUES
  ('case_request.submitted', 'notify_coordinators_new_request', 'notify_role',
    '{}'::jsonb, '{"roles":["coordinator","customer_agent","admin"]}'::jsonb,
    'Alert intake team to a newly submitted case request.', true, 10),
  ('case_request.converted', 'notify_sales_converted', 'notify_role',
    '{}'::jsonb, '{"roles":["sales","coordinator","admin"]}'::jsonb,
    'Inform sales/CRM that a case request has converted into a project.', true, 10),
  ('consent.signed', 'notify_clinical_consent_signed', 'notify_role',
    '{}'::jsonb, '{"roles":["doctor","clinical","coordinator"]}'::jsonb,
    'Notify clinical team that a patient consent was signed.', true, 10),
  ('clinical_finding.created', 'notify_clinical_new_finding', 'notify_role',
    '{}'::jsonb, '{"roles":["doctor","clinical"]}'::jsonb,
    'Surface new clinical findings to doctors.', true, 10),
  ('appointment.cancelled', 'notify_reception_cancelled', 'notify_role',
    '{}'::jsonb, '{"roles":["receptionist","coordinator","doctor"]}'::jsonb,
    'Reception/coordinator triggers rebooking workflow.', true, 10),
  ('appointment.no_show', 'notify_reception_no_show', 'notify_role',
    '{}'::jsonb, '{"roles":["receptionist","coordinator","doctor"]}'::jsonb,
    'Reception follows up on no-show patients.', true, 10),
  ('shipment.created', 'notify_dispatch_shipment_created', 'notify_role',
    '{}'::jsonb, '{"roles":["dispatch","coordinator"]}'::jsonb,
    'Confirm shipment created for tracking.', true, 10),
  ('shipment.delivered', 'notify_patient_doctor_delivered', 'notify_patient_doctor',
    '{}'::jsonb, '{}'::jsonb,
    'Patient and doctor learn that the shipment has arrived.', true, 10),
  ('invoice.overdue', 'notify_accounts_overdue', 'notify_role',
    '{}'::jsonb, '{"roles":["accounts","admin"]}'::jsonb,
    'Accounts is alerted to overdue invoices.', true, 10),
  ('aligner.change_overdue', 'notify_doctor_aligner_overdue', 'notify_role',
    '{}'::jsonb, '{"roles":["doctor","clinical","coordinator"]}'::jsonb,
    'Doctor/clinical team is alerted to overdue aligner changes.', true, 10),
  ('production.capacity_overload', 'notify_production_capacity', 'notify_role',
    '{}'::jsonb, '{"roles":["production","admin"]}'::jsonb,
    'Production lead alerted when an assignee is overloaded.', true, 10)
ON CONFLICT (event_type, name) DO NOTHING;
