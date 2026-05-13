
-- 1) Loosen the status check to support new lifecycle states
ALTER TABLE public.appointment_change_requests
  DROP CONSTRAINT IF EXISTS appointment_change_requests_status_check;

ALTER TABLE public.appointment_change_requests
  ADD CONSTRAINT appointment_change_requests_status_check
  CHECK (status IN ('pending','approved','rejected','withdrawn','superseded','counter_proposed','accepted_by_requester'));

-- 2) Counter-proposal columns (staff offers a different slot)
ALTER TABLE public.appointment_change_requests
  ADD COLUMN IF NOT EXISTS counter_start timestamptz,
  ADD COLUMN IF NOT EXISTS counter_end timestamptz;

-- 3) Notify provider + coordinators when a new change-request lands
CREATE OR REPLACE FUNCTION public.notify_appointment_change_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_provider uuid;
  v_patient uuid;
  v_recipient uuid;
BEGIN
  SELECT a.provider_id, a.patient_id INTO v_provider, v_patient
  FROM public.appointments a WHERE a.id = NEW.appointment_id;

  -- provider on the appointment
  IF v_provider IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, type, title, body, link, patient_id)
    VALUES (
      v_provider,
      'appointment_change_request',
      'Appointment change requested',
      coalesce(NEW.requester_kind,'staff') || ' requested to ' || NEW.request_type,
      '/appointments?request_id=' || NEW.id::text,
      v_patient
    )
    ON CONFLICT DO NOTHING;
  END IF;

  -- coordinators / customer agents
  FOR v_recipient IN
    SELECT ur.user_id FROM public.user_roles ur
    WHERE ur.role IN ('coordinator','customer_agent','admin')
  LOOP
    INSERT INTO public.notifications (user_id, type, title, body, link, patient_id)
    VALUES (
      v_recipient,
      'appointment_change_request',
      'Appointment change requested',
      coalesce(NEW.requester_kind,'staff') || ' requested to ' || NEW.request_type,
      '/appointments?request_id=' || NEW.id::text,
      v_patient
    )
    ON CONFLICT DO NOTHING;
  END LOOP;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- never block the insert on notification failure
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_acr_insert ON public.appointment_change_requests;
CREATE TRIGGER trg_notify_acr_insert
AFTER INSERT ON public.appointment_change_requests
FOR EACH ROW EXECUTE FUNCTION public.notify_appointment_change_request();

-- 4) Auto-supersede other pending requests when one is approved
CREATE OR REPLACE FUNCTION public.supersede_sibling_change_requests()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'approved' AND coalesce(OLD.status,'pending') <> 'approved' THEN
    UPDATE public.appointment_change_requests
       SET status = 'superseded',
           decision_note = coalesce(decision_note,'') || ' (superseded by ' || NEW.id::text || ')',
           updated_at = now()
     WHERE appointment_id = NEW.appointment_id
       AND id <> NEW.id
       AND status IN ('pending','counter_proposed');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_supersede_acr_siblings ON public.appointment_change_requests;
CREATE TRIGGER trg_supersede_acr_siblings
AFTER UPDATE OF status ON public.appointment_change_requests
FOR EACH ROW EXECUTE FUNCTION public.supersede_sibling_change_requests();

-- 5) Realtime
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'appointment_change_requests'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.appointment_change_requests';
  END IF;
END $$;
