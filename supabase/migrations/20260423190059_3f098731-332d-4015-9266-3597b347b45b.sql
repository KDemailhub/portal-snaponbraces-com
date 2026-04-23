-- Audit v3: extend appointment events + receptionist audit access

CREATE OR REPLACE FUNCTION public.emit_appointment_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    IF NEW.status = 'cancelled' THEN
      PERFORM emit_event('appointment.cancelled','appointment',NEW.id,NEW.patient_id,
        jsonb_build_object('provider_id',NEW.provider_id,'appointment_date',NEW.appointment_date,'start_time',NEW.start_time));
    ELSIF NEW.status = 'no_show' THEN
      PERFORM emit_event('appointment.no_show','appointment',NEW.id,NEW.patient_id,
        jsonb_build_object('provider_id',NEW.provider_id,'appointment_date',NEW.appointment_date,'start_time',NEW.start_time));
    ELSIF NEW.status = 'checked_in' THEN
      PERFORM emit_event('appointment.checked_in','appointment',NEW.id,NEW.patient_id,
        jsonb_build_object('provider_id',NEW.provider_id,'appointment_date',NEW.appointment_date,'start_time',NEW.start_time,'room',NEW.room));
    ELSIF NEW.status = 'completed' THEN
      PERFORM emit_event('appointment.completed','appointment',NEW.id,NEW.patient_id,
        jsonb_build_object('provider_id',NEW.provider_id,'appointment_date',NEW.appointment_date,'start_time',NEW.start_time,'type',NEW.type));
    END IF;
  END IF;
  RETURN NEW;
END$$;

CREATE OR REPLACE FUNCTION public.emit_appointment_rescheduled()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF (OLD.appointment_date IS DISTINCT FROM NEW.appointment_date
      OR OLD.start_time IS DISTINCT FROM NEW.start_time)
     AND COALESCE(NEW.status,'') IN ('scheduled','confirmed','pending_confirmation')
     AND COALESCE(OLD.status,'') NOT IN ('cancelled','rejected','no_show') THEN
    PERFORM emit_event('appointment.rescheduled','appointment',NEW.id,NEW.patient_id,
      jsonb_build_object(
        'provider_id', NEW.provider_id,
        'old_date', OLD.appointment_date,
        'old_time', OLD.start_time,
        'new_date', NEW.appointment_date,
        'new_time', NEW.start_time
      ));
  END IF;
  RETURN NEW;
END$$;

DROP TRIGGER IF EXISTS trg_emit_appointment_rescheduled ON public.appointments;
CREATE TRIGGER trg_emit_appointment_rescheduled
AFTER UPDATE OF appointment_date, start_time ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.emit_appointment_rescheduled();

-- Ensure unique constraint on reaction name for safe upserts
CREATE UNIQUE INDEX IF NOT EXISTS event_reactions_name_uidx ON public.event_reactions (name);

INSERT INTO public.event_reactions (name, event_type, handler, config, is_active, is_critical, run_order, description)
VALUES
  ('notify_provider_checked_in', 'appointment.checked_in', 'notify_user_from_payload',
   jsonb_build_object('payload_key','provider_id','title','Patient checked in','body','A patient has checked in for their appointment.'),
   true, false, 10, 'Notify provider when patient checks in'),
  ('notify_followup_after_completed', 'appointment.completed', 'notify_role',
   jsonb_build_object('roles', jsonb_build_array('coordinator'),'title','Appointment completed','body','Appointment finished — schedule follow-up if needed.'),
   true, false, 10, 'Coordinator nudge after completion'),
  ('notify_patient_rescheduled', 'appointment.rescheduled', 'notify_patient_doctor',
   jsonb_build_object('title','Appointment rescheduled','body','Your appointment time has changed.'),
   true, false, 10, 'Notify patient + doctor on reschedule')
ON CONFLICT (name) DO NOTHING;

UPDATE public.event_reactions
SET handler = 'notify_user_from_payload',
    config = jsonb_build_object(
      'payload_key','primary_doctor_id',
      'title','Aligner change overdue',
      'body','A patient is overdue for their next aligner change.'
    )
WHERE name = 'notify_doctor_aligner_overdue';

DROP POLICY IF EXISTS "Staff can read domain audit logs" ON public.audit_logs;
CREATE POLICY "Staff can read domain audit logs" ON public.audit_logs
FOR SELECT USING (
  (has_role(auth.uid(), 'production'::text) AND target_type = ANY (ARRAY['production_job','production_stage','shipment','inventory_item','inventory_transaction']))
  OR (has_role(auth.uid(), 'coordinator'::text) AND target_type = ANY (ARRAY['production_job','production_stage','shipment','case_request','patient','appointment']))
  OR (has_role(auth.uid(), 'dispatch'::text) AND target_type = ANY (ARRAY['shipment','production_job']))
  OR (has_role(auth.uid(), 'designer'::text) AND target_type = ANY (ARRAY['production_job','production_stage']))
  OR (has_role(auth.uid(), 'accounts'::text) AND target_type = ANY (ARRAY['invoice','receipt','expense']))
  OR (has_role(auth.uid(), 'customer_agent'::text) AND target_type = ANY (ARRAY['case_request','patient','production_job']))
  OR (has_role(auth.uid(), 'receptionist'::text) AND target_type = ANY (ARRAY['appointment','patient']))
);