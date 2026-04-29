-- ============================================================================
-- DEVICE LOTS — universal lot spine for non-aligner products
-- ============================================================================

CREATE TABLE public.device_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  case_request_id uuid REFERENCES public.case_requests(id) ON DELETE SET NULL,
  production_job_id uuid REFERENCES public.production_jobs(id) ON DELETE SET NULL,
  shipment_id uuid REFERENCES public.shipments(id) ON DELETE SET NULL,
  device_type text NOT NULL,
  device_subtype text,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  arch text CHECK (arch IN ('upper','lower','both','n/a')),
  status text NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned','awaiting_approval','approved','in_production',
                      'ready_dispatch','shipped','delivered','acknowledged',
                      'handed_over','completed','cancelled')),
  approval_required boolean NOT NULL DEFAULT false,
  approval_requested_at timestamptz,
  approval_requested_by uuid,
  approved_at timestamptz,
  approved_by uuid,
  eta_ship_date date,
  eta_delivery_date date,
  shipped_at timestamptz,
  delivered_at timestamptz,
  acknowledged_at timestamptz,
  acknowledged_by uuid,
  handed_over_at timestamptz,
  handed_over_by uuid,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_device_lots_patient ON public.device_lots(patient_id, status);
CREATE INDEX idx_device_lots_job ON public.device_lots(production_job_id) WHERE production_job_id IS NOT NULL;
CREATE INDEX idx_device_lots_shipment ON public.device_lots(shipment_id) WHERE shipment_id IS NOT NULL;
CREATE INDEX idx_device_lots_open ON public.device_lots(status) WHERE status NOT IN ('completed','cancelled','handed_over');

ALTER TABLE public.device_lots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "device_lots readable by patient access"
  ON public.device_lots FOR SELECT TO authenticated
  USING (has_role(auth.uid(),'admin'::text) OR can_access_patient(auth.uid(), patient_id));

CREATE POLICY "device_lots staff insert"
  ON public.device_lots FOR INSERT TO authenticated
  WITH CHECK (
    has_role(auth.uid(),'admin'::text) OR (
      (has_role(auth.uid(),'doctor'::text) OR has_role(auth.uid(),'coordinator'::text)
       OR has_role(auth.uid(),'production'::text) OR has_role(auth.uid(),'lab'::text)
       OR has_role(auth.uid(),'designer'::text) OR has_role(auth.uid(),'dispatch'::text)
       OR has_role(auth.uid(),'clinic'::text))
      AND can_access_patient(auth.uid(), patient_id)
    )
  );

CREATE POLICY "device_lots staff update"
  ON public.device_lots FOR UPDATE TO authenticated
  USING (
    has_role(auth.uid(),'admin'::text) OR (
      (NOT has_role(auth.uid(),'patient'::text))
      AND can_access_patient(auth.uid(), patient_id)
    )
  );

CREATE POLICY "device_lots admin delete"
  ON public.device_lots FOR DELETE TO authenticated
  USING (has_role(auth.uid(),'admin'::text));

CREATE TRIGGER trg_device_lots_updated_at
  BEFORE UPDATE ON public.device_lots
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============================================================================
-- VENDOR ORDERS — outsourced production tracking (manual status timeline)
-- ============================================================================

CREATE TABLE public.vendor_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_kind text NOT NULL CHECK (lot_kind IN ('aligner_lot','device_lot')),
  lot_id uuid NOT NULL,
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  production_job_id uuid REFERENCES public.production_jobs(id) ON DELETE SET NULL,
  vendor_entity_id uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL,
  vendor_name text NOT NULL,
  vendor_email text,
  status text NOT NULL DEFAULT 'pending_email'
    CHECK (status IN ('pending_email','email_sent','acknowledged','in_production',
                      'shipped_by_vendor','received','cancelled')),
  tracking_number text,
  tracking_url text,
  carrier text,
  sent_email_communication_id uuid,
  ack_received_at timestamptz,
  expected_arrival_date date,
  received_at timestamptz,
  received_by uuid,
  manual_status_notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_vendor_orders_lot ON public.vendor_orders(lot_kind, lot_id);
CREATE INDEX idx_vendor_orders_patient ON public.vendor_orders(patient_id, status);
CREATE INDEX idx_vendor_orders_open ON public.vendor_orders(status) WHERE status NOT IN ('received','cancelled');

ALTER TABLE public.vendor_orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "vendor_orders readable by patient access"
  ON public.vendor_orders FOR SELECT TO authenticated
  USING (has_role(auth.uid(),'admin'::text) OR can_access_patient(auth.uid(), patient_id));

CREATE POLICY "vendor_orders admin/coordinator/dispatch write"
  ON public.vendor_orders FOR INSERT TO authenticated
  WITH CHECK (
    has_role(auth.uid(),'admin'::text)
    OR has_role(auth.uid(),'coordinator'::text)
    OR has_role(auth.uid(),'dispatch'::text)
    OR has_role(auth.uid(),'production'::text)
  );

CREATE POLICY "vendor_orders admin/coordinator/dispatch update"
  ON public.vendor_orders FOR UPDATE TO authenticated
  USING (
    has_role(auth.uid(),'admin'::text)
    OR has_role(auth.uid(),'coordinator'::text)
    OR has_role(auth.uid(),'dispatch'::text)
    OR has_role(auth.uid(),'production'::text)
  );

CREATE POLICY "vendor_orders admin delete"
  ON public.vendor_orders FOR DELETE TO authenticated
  USING (has_role(auth.uid(),'admin'::text));

CREATE TRIGGER trg_vendor_orders_updated_at
  BEFORE UPDATE ON public.vendor_orders
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============================================================================
-- UNIFIED VIEW
-- ============================================================================

CREATE OR REPLACE VIEW public.v_all_lots AS
  SELECT id, 'aligner_lot'::text AS kind, patient_id, production_job_id, shipment_id,
         device_type, NULL::text AS device_subtype, 1 AS quantity, arch, status,
         approval_required, approved_at, eta_ship_date, eta_delivery_date,
         shipped_at, delivered_at, acknowledged_at, handed_over_at,
         notes, created_at, updated_at
    FROM public.aligner_lots
  UNION ALL
  SELECT id, 'device_lot'::text AS kind, patient_id, production_job_id, shipment_id,
         device_type, device_subtype, quantity, arch, status,
         approval_required, approved_at, eta_ship_date, eta_delivery_date,
         shipped_at, delivered_at, acknowledged_at, handed_over_at,
         notes, created_at, updated_at
    FROM public.device_lots;

GRANT SELECT ON public.v_all_lots TO authenticated;

-- ============================================================================
-- TRIGGERS — vendor order to lot sync + ledger
-- ============================================================================

CREATE OR REPLACE FUNCTION public.tg_device_lot_state_to_note()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _msg text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status = NEW.status THEN RETURN NEW; END IF;
  _msg := 'Device lot ' || NEW.device_type || ' → ' || NEW.status;
  INSERT INTO public.communications (
    sender_id, sender_name, case_id, subject, message, content,
    related_id, related_type, type
  ) VALUES (
    COALESCE(auth.uid(), NEW.created_by),
    'System', NEW.patient_id, _msg, _msg, _msg,
    NEW.id, 'device_lot', 'state_change'
  );
  RETURN NEW;
END $$;

CREATE TRIGGER tg_device_lot_state_to_note
  AFTER INSERT OR UPDATE OF status ON public.device_lots
  FOR EACH ROW EXECUTE FUNCTION public.tg_device_lot_state_to_note();

CREATE OR REPLACE FUNCTION public.tg_vendor_order_to_lot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _new_lot_status text;
BEGIN
  -- map vendor status → lot status
  _new_lot_status := CASE NEW.status
    WHEN 'pending_email'    THEN 'awaiting_approval'
    WHEN 'email_sent'       THEN 'in_production'
    WHEN 'acknowledged'     THEN 'in_production'
    WHEN 'in_production'    THEN 'in_production'
    WHEN 'shipped_by_vendor' THEN 'shipped'
    WHEN 'received'         THEN 'ready_dispatch'
    WHEN 'cancelled'        THEN 'cancelled'
    ELSE NULL
  END;

  IF _new_lot_status IS NULL THEN RETURN NEW; END IF;

  IF NEW.lot_kind = 'aligner_lot' THEN
    UPDATE public.aligner_lots SET status = _new_lot_status, updated_at = now()
     WHERE id = NEW.lot_id AND status <> _new_lot_status;
  ELSIF NEW.lot_kind = 'device_lot' THEN
    UPDATE public.device_lots SET status = _new_lot_status, updated_at = now()
     WHERE id = NEW.lot_id AND status <> _new_lot_status;
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER tg_vendor_order_to_lot
  AFTER INSERT OR UPDATE OF status ON public.vendor_orders
  FOR EACH ROW EXECUTE FUNCTION public.tg_vendor_order_to_lot();

-- ============================================================================
-- RPC: approve_device_lot_production
-- ============================================================================

CREATE OR REPLACE FUNCTION public.approve_device_lot_production(
  _lot_id uuid,
  _vendor_name text DEFAULT NULL,
  _vendor_email text DEFAULT NULL,
  _vendor_message text DEFAULT NULL,
  _vendor_entity_id uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _lot public.device_lots;
  _job_id uuid;
  _vendor_id uuid;
  _comm_id uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'auth required'; END IF;
  SELECT * INTO _lot FROM public.device_lots WHERE id = _lot_id FOR UPDATE;
  IF _lot.id IS NULL THEN RAISE EXCEPTION 'lot not found'; END IF;

  IF NOT (has_role(_uid,'admin') OR has_role(_uid,'coordinator')
       OR has_role(_uid,'production') OR has_role(_uid,'doctor')) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF NOT can_access_patient(_uid, _lot.patient_id) THEN
    RAISE EXCEPTION 'no access to patient';
  END IF;

  -- Idempotent: reuse existing job if present
  IF _lot.production_job_id IS NOT NULL THEN
    _job_id := _lot.production_job_id;
  ELSE
    INSERT INTO public.production_jobs (
      patient_id, work_order_type, status, current_stage, priority, created_by
    ) VALUES (
      _lot.patient_id, _lot.device_type, 'in_progress', 'queued', 'normal', _uid
    ) RETURNING id INTO _job_id;
  END IF;

  UPDATE public.device_lots
     SET production_job_id = _job_id,
         approved_at = now(), approved_by = _uid,
         status = CASE WHEN _vendor_name IS NOT NULL THEN 'awaiting_approval' ELSE 'in_production' END,
         updated_at = now()
   WHERE id = _lot_id;

  -- Outsource: create vendor_order + log communication
  IF _vendor_name IS NOT NULL THEN
    INSERT INTO public.communications (
      sender_id, sender_name, case_id, subject, message, content,
      related_id, related_type, type
    ) VALUES (
      _uid, COALESCE((SELECT display_name FROM profiles WHERE user_id = _uid), 'Admin'),
      _lot.patient_id,
      'Production request to ' || _vendor_name,
      COALESCE(_vendor_message, 'Please produce ' || _lot.device_type || ' for patient.'),
      COALESCE(_vendor_message, 'Please produce ' || _lot.device_type || ' for patient.'),
      _lot_id::text, 'device_lot', 'vendor_email'
    ) RETURNING id INTO _comm_id;

    INSERT INTO public.vendor_orders (
      lot_kind, lot_id, patient_id, production_job_id,
      vendor_entity_id, vendor_name, vendor_email,
      status, sent_email_communication_id, created_by
    ) VALUES (
      'device_lot', _lot_id, _lot.patient_id, _job_id,
      _vendor_entity_id, _vendor_name, _vendor_email,
      'email_sent', _comm_id, _uid
    ) RETURNING id INTO _vendor_id;
  END IF;

  RETURN _job_id;
END $$;

-- ============================================================================
-- RPC: mark_vendor_received — closes vendor order, snaps lot back to internal pipeline
-- ============================================================================

CREATE OR REPLACE FUNCTION public.mark_vendor_received(
  _vendor_order_id uuid,
  _notes text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _vo public.vendor_orders;
  _device_type text;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'auth required'; END IF;
  SELECT * INTO _vo FROM public.vendor_orders WHERE id = _vendor_order_id FOR UPDATE;
  IF _vo.id IS NULL THEN RAISE EXCEPTION 'vendor order not found'; END IF;

  IF NOT (has_role(_uid,'admin') OR has_role(_uid,'coordinator')
       OR has_role(_uid,'dispatch') OR has_role(_uid,'production')) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  UPDATE public.vendor_orders
     SET status = 'received', received_at = now(), received_by = _uid,
         manual_status_notes = COALESCE(manual_status_notes,'') ||
                               CASE WHEN _notes IS NULL THEN '' ELSE E'\n[received] '||_notes END,
         updated_at = now()
   WHERE id = _vendor_order_id;

  -- Auto-create inventory item for tangible devices
  IF _vo.lot_kind = 'device_lot' THEN
    SELECT device_type INTO _device_type FROM public.device_lots WHERE id = _vo.lot_id;
    IF _device_type IS NOT NULL THEN
      INSERT INTO public.inventory_items (name, category, unit, current_stock, supplier, notes)
      VALUES (
        _device_type || ' (vendor lot ' || left(_vo.id::text, 8) || ')',
        _device_type, 'pcs', 1, _vo.vendor_name,
        'Auto-created on vendor receipt for patient ' || _vo.patient_id::text
      );
    END IF;
  END IF;
END $$;

-- ============================================================================
-- RPC: request_production_from_report — clinic CTA after approving a report
-- ============================================================================

CREATE OR REPLACE FUNCTION public.request_production_from_report(
  _patient_id uuid,
  _plan_id uuid DEFAULT NULL,
  _device_type text DEFAULT 'crown',
  _notes text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _cr_id uuid;
  _journey_id uuid;
  _admin uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'auth required'; END IF;
  IF NOT can_access_patient(_uid, _patient_id) THEN
    RAISE EXCEPTION 'no access to patient';
  END IF;
  IF NOT (has_role(_uid,'admin') OR has_role(_uid,'clinic') OR has_role(_uid,'doctor')) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  INSERT INTO public.case_requests (
    patient_id, request_type, work_order_type, notes,
    status, user_id, is_submitted
  ) VALUES (
    _patient_id, 'production_from_report', _device_type,
    COALESCE(_notes, 'Production approved from report'),
    'submitted', _uid, true
  ) RETURNING id INTO _cr_id;

  INSERT INTO public.journeys (kind, subject_kind, subject_id, patient_id, goal, status, created_by)
  VALUES ('production_request','case_request', _cr_id, _patient_id,
          'Production request from clinic ('||_device_type||')', 'active', _uid)
  RETURNING id INTO _journey_id;

  INSERT INTO public.journey_steps (journey_id, seq, title, description, status)
  VALUES (_journey_id, 1, 'Review production request',
          'Clinic-approved report — decide in-house or outsource', 'pending');

  -- Notify all admins via bell
  FOR _admin IN SELECT user_id FROM public.user_roles WHERE role = 'admin' LOOP
    INSERT INTO public.notifications (user_id, title, body, link)
    VALUES (_admin, 'New production request',
            'Clinic approved a report and requested production: ' || _device_type,
            '/patient/' || _patient_id::text);
  END LOOP;

  RETURN _cr_id;
END $$;

-- ============================================================================
-- PERMISSIONS — granular production resources
-- ============================================================================

INSERT INTO public.permissions (module, action, resource, description) VALUES
  ('production','view','report','View diagnostic report / treatment plan output'),
  ('production','view','design','View raw design files (STL, deck, internal notes)'),
  ('production','approve','report','Approve a report and trigger production request'),
  ('production','create','request','Submit production request to admin')
ON CONFLICT DO NOTHING;

-- Default seeds
WITH p AS (SELECT id, module, action, resource FROM public.permissions
           WHERE module='production' AND resource IN ('report','design','request'))
INSERT INTO public.role_permissions (role, permission_id, resource)
SELECT r.role, p.id, p.resource
FROM p
CROSS JOIN (VALUES
  ('clinic','view','report'),
  ('clinic','approve','report'),
  ('clinic','create','request'),
  ('doctor','view','report'),
  ('doctor','view','design'),
  ('doctor','approve','report'),
  ('doctor','create','request'),
  ('lab','view','report'),
  ('lab','view','design'),
  ('production','view','report'),
  ('production','view','design'),
  ('designer','view','report'),
  ('designer','view','design'),
  ('coordinator','view','report'),
  ('coordinator','view','design'),
  ('coordinator','approve','report'),
  ('dispatch','view','report')
) AS r(role, action, resource)
WHERE p.action = r.action AND p.resource = r.resource
ON CONFLICT DO NOTHING;

-- ============================================================================
-- REALTIME
-- ============================================================================

ALTER PUBLICATION supabase_realtime ADD TABLE public.device_lots;
ALTER PUBLICATION supabase_realtime ADD TABLE public.vendor_orders;
