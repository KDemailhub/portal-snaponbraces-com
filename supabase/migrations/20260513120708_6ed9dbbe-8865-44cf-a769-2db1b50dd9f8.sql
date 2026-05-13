
-- 1. provider_booking_settings
CREATE TABLE IF NOT EXISTS public.provider_booking_settings (
  user_id uuid PRIMARY KEY,
  slot_minutes int NOT NULL DEFAULT 30,
  day_start_minute int NOT NULL DEFAULT 540,
  day_end_minute int NOT NULL DEFAULT 1080,
  lead_time_minutes int NOT NULL DEFAULT 60,
  horizon_days int NOT NULL DEFAULT 21,
  weekdays int[] NOT NULL DEFAULT ARRAY[1,2,3,4,5,6],
  default_appt_type text NOT NULL DEFAULT 'consultation',
  default_appt_duration int NOT NULL DEFAULT 30,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
ALTER TABLE public.provider_booking_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pbs read self or staff" ON public.provider_booking_settings;
CREATE POLICY "pbs read self or staff" ON public.provider_booking_settings
  FOR SELECT TO authenticated USING (
    user_id = auth.uid()
    OR has_role(auth.uid(),'admin')
    OR has_role(auth.uid(),'coordinator')
    OR has_role(auth.uid(),'customer_agent')
  );
DROP POLICY IF EXISTS "pbs upsert self" ON public.provider_booking_settings;
CREATE POLICY "pbs upsert self" ON public.provider_booking_settings
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid() OR has_role(auth.uid(),'admin')
  );
DROP POLICY IF EXISTS "pbs update self" ON public.provider_booking_settings;
CREATE POLICY "pbs update self" ON public.provider_booking_settings
  FOR UPDATE TO authenticated USING (
    user_id = auth.uid() OR has_role(auth.uid(),'admin')
  );
DROP POLICY IF EXISTS "pbs delete admin" ON public.provider_booking_settings;
CREATE POLICY "pbs delete admin" ON public.provider_booking_settings
  FOR DELETE TO authenticated USING (has_role(auth.uid(),'admin'));

DROP TRIGGER IF EXISTS trg_pbs_touch ON public.provider_booking_settings;
CREATE TRIGGER trg_pbs_touch BEFORE UPDATE ON public.provider_booking_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 2. recurrence on availability_blocks
ALTER TABLE public.availability_blocks
  ADD COLUMN IF NOT EXISTS recurrence jsonb;

-- 3. notification trigger for booking_requests
CREATE OR REPLACE FUNCTION public.notify_booking_request_received()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_provider uuid;
  v_link_patient uuid;
  v_title text;
  v_body text;
  v_link text;
  r record;
BEGIN
  IF TG_OP <> 'INSERT' THEN RETURN NEW; END IF;
  SELECT bl.provider_user_id, bl.patient_id INTO v_provider, v_link_patient
  FROM public.booking_links bl WHERE bl.id = NEW.link_id;

  v_title := 'New booking request · ' || COALESCE(NEW.requester_name,'guest');
  v_body  := to_char(NEW.requested_start AT TIME ZONE 'UTC','DD Mon HH24:MI')
             || COALESCE(' · ' || NULLIF(NEW.notes,''), '');
  v_link  := '/appointments?tab=requests&request_id=' || NEW.id::text;

  -- provider
  IF v_provider IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, title, body, link)
    VALUES (v_provider, v_title, v_body, v_link);
  END IF;

  -- coordinators + customer agents (dedup against provider)
  FOR r IN
    SELECT DISTINCT ur.user_id
    FROM public.user_roles ur
    WHERE ur.role IN ('coordinator','customer_agent','admin')
      AND ur.user_id IS DISTINCT FROM v_provider
  LOOP
    INSERT INTO public.notifications (user_id, title, body, link)
    VALUES (r.user_id, v_title, v_body, v_link);
  END LOOP;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_breq_notify ON public.booking_requests;
CREATE TRIGGER trg_breq_notify AFTER INSERT ON public.booking_requests
FOR EACH ROW EXECUTE FUNCTION public.notify_booking_request_received();

-- 4. notify patient (via booking_request) on approval - update notification to requester is via email; in-app n/a (no auth). Skip.

-- 5. realtime
DO $$ BEGIN
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.provider_booking_settings; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.booking_requests; EXCEPTION WHEN duplicate_object THEN NULL; END;
END $$;
