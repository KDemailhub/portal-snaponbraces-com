
-- ============================================================
-- INEO-style appointment + booking-link foundation (v2)
-- Bridge generated columns omitted; app-layer computes timestamps.
-- ============================================================

-- ---------- 1. availability_blocks (HARD, provider-scoped) ----------
CREATE TABLE IF NOT EXISTS public.availability_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_user_id uuid NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  reason text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT availability_blocks_window_chk CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_avail_blocks_provider_window
  ON public.availability_blocks (provider_user_id, starts_at, ends_at);
ALTER TABLE public.availability_blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "avail blocks read" ON public.availability_blocks;
CREATE POLICY "avail blocks read" ON public.availability_blocks
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "avail blocks self insert" ON public.availability_blocks;
CREATE POLICY "avail blocks self insert" ON public.availability_blocks
  FOR INSERT TO authenticated
  WITH CHECK (
    provider_user_id = auth.uid()
    OR has_role(auth.uid(), 'admin')
    OR has_role(auth.uid(), 'coordinator')
  );

DROP POLICY IF EXISTS "avail blocks self update" ON public.availability_blocks;
CREATE POLICY "avail blocks self update" ON public.availability_blocks
  FOR UPDATE TO authenticated USING (
    provider_user_id = auth.uid() OR has_role(auth.uid(), 'admin') OR created_by = auth.uid()
  );

DROP POLICY IF EXISTS "avail blocks self delete" ON public.availability_blocks;
CREATE POLICY "avail blocks self delete" ON public.availability_blocks
  FOR DELETE TO authenticated USING (
    provider_user_id = auth.uid() OR has_role(auth.uid(), 'admin') OR created_by = auth.uid()
  );

-- ---------- 2. personal_blocks (SOFT, owner-only) ----------
CREATE TABLE IF NOT EXISTS public.personal_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL DEFAULT auth.uid(),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT personal_blocks_window_chk CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_personal_blocks_owner
  ON public.personal_blocks (owner_user_id, starts_at);
ALTER TABLE public.personal_blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "personal blocks owner all" ON public.personal_blocks;
CREATE POLICY "personal blocks owner all" ON public.personal_blocks
  FOR ALL TO authenticated
  USING (owner_user_id = auth.uid() OR has_role(auth.uid(),'admin'))
  WITH CHECK (owner_user_id = auth.uid());

-- ---------- 3. appointment_change_requests ----------
CREATE TABLE IF NOT EXISTS public.appointment_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  request_type text NOT NULL CHECK (request_type IN ('reschedule','cancel')),
  proposed_start timestamptz,
  proposed_end timestamptz,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','withdrawn')),
  requested_by uuid,
  requester_kind text NOT NULL DEFAULT 'staff' CHECK (requester_kind IN ('staff','patient_companion','doctor')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_acr_appt ON public.appointment_change_requests (appointment_id, status);
CREATE INDEX IF NOT EXISTS idx_acr_status_created ON public.appointment_change_requests (status, created_at DESC);
ALTER TABLE public.appointment_change_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "acr read by patient access" ON public.appointment_change_requests;
CREATE POLICY "acr read by patient access" ON public.appointment_change_requests
  FOR SELECT TO authenticated USING (
    has_role(auth.uid(),'admin')
    OR EXISTS (
      SELECT 1 FROM public.appointments a
      WHERE a.id = appointment_change_requests.appointment_id
        AND can_access_patient(auth.uid(), a.patient_id)
    )
  );

DROP POLICY IF EXISTS "acr insert by patient access" ON public.appointment_change_requests;
CREATE POLICY "acr insert by patient access" ON public.appointment_change_requests
  FOR INSERT TO authenticated WITH CHECK (
    requested_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.appointments a
      WHERE a.id = appointment_change_requests.appointment_id
        AND can_access_patient(auth.uid(), a.patient_id)
    )
  );

DROP POLICY IF EXISTS "acr update by deciders" ON public.appointment_change_requests;
CREATE POLICY "acr update by deciders" ON public.appointment_change_requests
  FOR UPDATE TO authenticated USING (
    has_role(auth.uid(),'admin')
    OR has_role(auth.uid(),'coordinator')
    OR has_role(auth.uid(),'customer_agent')
    OR EXISTS (
      SELECT 1 FROM public.appointments a
      WHERE a.id = appointment_change_requests.appointment_id AND a.provider_id = auth.uid()
    )
  );

-- ---------- 4. booking_link_settings (singleton) ----------
CREATE TABLE IF NOT EXISTS public.booking_link_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id = true),
  default_ttl_minutes int NOT NULL DEFAULT 1440,
  slot_minutes int NOT NULL DEFAULT 30,
  day_start_minute int NOT NULL DEFAULT 540,
  day_end_minute int NOT NULL DEFAULT 1080,
  lead_time_minutes int NOT NULL DEFAULT 60,
  horizon_days int NOT NULL DEFAULT 21,
  weekdays int[] NOT NULL DEFAULT ARRAY[1,2,3,4,5,6],
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.booking_link_settings (id) VALUES (true) ON CONFLICT DO NOTHING;
ALTER TABLE public.booking_link_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bls read all" ON public.booking_link_settings;
CREATE POLICY "bls read all" ON public.booking_link_settings
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "bls admin write" ON public.booking_link_settings;
CREATE POLICY "bls admin write" ON public.booking_link_settings
  FOR UPDATE TO authenticated USING (has_role(auth.uid(),'admin'))
  WITH CHECK (has_role(auth.uid(),'admin'));

-- ---------- 5. booking_links ----------
CREATE TABLE IF NOT EXISTS public.booking_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_user_id uuid NOT NULL,
  scope text NOT NULL DEFAULT 'clinic_share'
    CHECK (scope IN ('clinic_share','patient_companion','lead_capture')),
  patient_id uuid REFERENCES public.patients(id) ON DELETE SET NULL,
  token_hash text NOT NULL UNIQUE,
  token_prefix text NOT NULL,
  pin_hash text,
  purpose text,
  expires_at timestamptz NOT NULL,
  max_uses int NOT NULL DEFAULT 50,
  used_count int NOT NULL DEFAULT 0,
  revoked_at timestamptz,
  revoked_by uuid,
  revoked_reason text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_booking_links_provider_active
  ON public.booking_links (provider_user_id, scope, revoked_at, expires_at);
ALTER TABLE public.booking_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "blinks read staff" ON public.booking_links;
CREATE POLICY "blinks read staff" ON public.booking_links
  FOR SELECT TO authenticated USING (
    has_role(auth.uid(),'admin')
    OR has_role(auth.uid(),'coordinator')
    OR has_role(auth.uid(),'customer_agent')
    OR has_role(auth.uid(),'clinic')
    OR has_role(auth.uid(),'lab')
    OR provider_user_id = auth.uid()
    OR created_by = auth.uid()
  );

DROP POLICY IF EXISTS "blinks insert staff" ON public.booking_links;
CREATE POLICY "blinks insert staff" ON public.booking_links
  FOR INSERT TO authenticated WITH CHECK (
    created_by = auth.uid()
    AND (
      has_role(auth.uid(),'admin')
      OR has_role(auth.uid(),'coordinator')
      OR has_role(auth.uid(),'customer_agent')
      OR provider_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "blinks revoke" ON public.booking_links;
CREATE POLICY "blinks revoke" ON public.booking_links
  FOR UPDATE TO authenticated USING (
    has_role(auth.uid(),'admin')
    OR has_role(auth.uid(),'coordinator')
    OR has_role(auth.uid(),'customer_agent')
    OR created_by = auth.uid()
    OR provider_user_id = auth.uid()
  );

-- ---------- 6. booking_requests ----------
CREATE TABLE IF NOT EXISTS public.booking_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id uuid NOT NULL REFERENCES public.booking_links(id) ON DELETE CASCADE,
  requester_name text NOT NULL,
  requester_phone text,
  requester_email text,
  requested_start timestamptz NOT NULL,
  requested_end timestamptz NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected','rescheduled','cancelled')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  appointment_id uuid REFERENCES public.appointments(id) ON DELETE SET NULL,
  ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_breq_link_status ON public.booking_requests (link_id, status);
CREATE INDEX IF NOT EXISTS idx_breq_status_created ON public.booking_requests (status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_breq_idem
  ON public.booking_requests (link_id, requester_phone, requested_start)
  WHERE requester_phone IS NOT NULL;
ALTER TABLE public.booking_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "breq read staff" ON public.booking_requests;
CREATE POLICY "breq read staff" ON public.booking_requests
  FOR SELECT TO authenticated USING (
    has_role(auth.uid(),'admin')
    OR has_role(auth.uid(),'coordinator')
    OR has_role(auth.uid(),'customer_agent')
    OR EXISTS (
      SELECT 1 FROM public.booking_links bl
      WHERE bl.id = booking_requests.link_id
        AND (bl.provider_user_id = auth.uid() OR bl.created_by = auth.uid())
    )
  );

DROP POLICY IF EXISTS "breq decide staff" ON public.booking_requests;
CREATE POLICY "breq decide staff" ON public.booking_requests
  FOR UPDATE TO authenticated USING (
    has_role(auth.uid(),'admin')
    OR has_role(auth.uid(),'coordinator')
    OR has_role(auth.uid(),'customer_agent')
    OR EXISTS (
      SELECT 1 FROM public.booking_links bl
      WHERE bl.id = booking_requests.link_id AND bl.provider_user_id = auth.uid()
    )
  );

-- ---------- 7. updated_at + lifecycle triggers ----------
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

DROP TRIGGER IF EXISTS trg_avail_touch ON public.availability_blocks;
CREATE TRIGGER trg_avail_touch BEFORE UPDATE ON public.availability_blocks
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_acr_touch ON public.appointment_change_requests;
CREATE TRIGGER trg_acr_touch BEFORE UPDATE ON public.appointment_change_requests
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE OR REPLACE FUNCTION public.emit_acr_event()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_patient uuid; v_event text;
BEGIN
  SELECT patient_id INTO v_patient FROM public.appointments WHERE id = NEW.appointment_id;
  IF (TG_OP = 'INSERT') THEN v_event := 'appointment.change_requested';
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN v_event := 'appointment.change_' || NEW.status;
  ELSE RETURN NEW; END IF;
  PERFORM emit_event(v_event, 'appointment', NEW.appointment_id::text, v_patient,
    jsonb_build_object('request_id', NEW.id, 'request_type', NEW.request_type, 'status', NEW.status));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_acr_emit ON public.appointment_change_requests;
CREATE TRIGGER trg_acr_emit AFTER INSERT OR UPDATE ON public.appointment_change_requests
FOR EACH ROW EXECUTE FUNCTION public.emit_acr_event();

CREATE OR REPLACE FUNCTION public.emit_booking_link_event()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (TG_OP = 'INSERT') THEN
    PERFORM emit_event('booking_link.minted','booking_link', NEW.id::text, NEW.patient_id,
      jsonb_build_object('scope', NEW.scope, 'expires_at', NEW.expires_at));
  ELSIF NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL THEN
    PERFORM emit_event('booking_link.revoked','booking_link', NEW.id::text, NEW.patient_id,
      jsonb_build_object('reason', NEW.revoked_reason));
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_blink_emit ON public.booking_links;
CREATE TRIGGER trg_blink_emit AFTER INSERT OR UPDATE ON public.booking_links
FOR EACH ROW EXECUTE FUNCTION public.emit_booking_link_event();

CREATE OR REPLACE FUNCTION public.emit_booking_request_event()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_event text;
BEGIN
  IF (TG_OP = 'INSERT') THEN v_event := 'booking_request.received';
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN v_event := 'booking_request.' || NEW.status;
  ELSE RETURN NEW; END IF;
  PERFORM emit_event(v_event,'booking_request', NEW.id::text, NULL,
    jsonb_build_object('link_id', NEW.link_id, 'status', NEW.status, 'appointment_id', NEW.appointment_id));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_breq_emit ON public.booking_requests;
CREATE TRIGGER trg_breq_emit AFTER INSERT OR UPDATE ON public.booking_requests
FOR EACH ROW EXECUTE FUNCTION public.emit_booking_request_event();

-- ---------- 8. Permission seeds ----------
INSERT INTO public.permissions (module, action, description) VALUES
  ('appointments','block_hard','Mark own bookable time as unavailable'),
  ('appointments','note_self','Mark personal busy notes on own calendar'),
  ('appointments','companion_request','Patients propose changes via companion link (token-gated)'),
  ('booking_link','create','Mint shareable booking links'),
  ('booking_link','view','View booking links and their audit'),
  ('booking_link','revoke','Revoke booking links'),
  ('booking_link','decide','Decide booking requests (approve/reject/reschedule)'),
  ('booking_link','administer','Edit booking link global settings')
ON CONFLICT (module, action, COALESCE(resource,'')) DO NOTHING;

WITH p AS (
  SELECT id, module, action FROM public.permissions
  WHERE module IN ('appointments','booking_link')
)
INSERT INTO public.role_permissions (role, permission_id, scope)
SELECT r.role, p.id, 'global'
FROM p
JOIN (VALUES
  ('appointments','block_hard','admin'),('appointments','block_hard','doctor'),
  ('appointments','note_self','admin'),('appointments','note_self','user'),
  ('appointments','note_self','doctor'),('appointments','note_self','coordinator'),
  ('appointments','note_self','customer_agent'),('appointments','note_self','accounts'),
  ('appointments','note_self','sales'),('appointments','note_self','production'),
  ('appointments','note_self','dispatch'),('appointments','note_self','designer'),
  ('appointments','note_self','receptionist'),('appointments','note_self','lab'),
  ('appointments','note_self','clinic'),
  ('booking_link','create','admin'),('booking_link','create','coordinator'),
  ('booking_link','create','customer_agent'),('booking_link','create','doctor'),
  ('booking_link','view','admin'),('booking_link','view','coordinator'),
  ('booking_link','view','customer_agent'),('booking_link','view','doctor'),
  ('booking_link','view','clinic'),('booking_link','view','lab'),
  ('booking_link','revoke','admin'),('booking_link','revoke','coordinator'),
  ('booking_link','revoke','customer_agent'),('booking_link','revoke','doctor'),
  ('booking_link','decide','admin'),('booking_link','decide','coordinator'),
  ('booking_link','decide','customer_agent'),('booking_link','decide','doctor'),
  ('booking_link','administer','admin')
) r(module,action,role) ON r.module=p.module AND r.action=p.action
ON CONFLICT DO NOTHING;

-- ---------- 9. Realtime publication ----------
DO $$ BEGIN
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.availability_blocks; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.personal_blocks; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.appointment_change_requests; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.booking_links; EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.booking_requests; EXCEPTION WHEN duplicate_object THEN NULL; END;
END $$;
