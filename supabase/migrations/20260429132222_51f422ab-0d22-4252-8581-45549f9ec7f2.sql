-- ============================================================================
-- ALIGNER LOTS — closed-loop production/dispatch/handover spine
-- ----------------------------------------------------------------------------
-- A "lot" is a planned shipment-able batch of aligner stages (e.g. 1–7) of a
-- treatment. Each lot owns its own production_job and shipment, and carries
-- a state machine from `planned` → `handed_over`. Same shape can later cover
-- retainers/splints/models via the `device_type` column.
-- ============================================================================

CREATE TABLE public.aligner_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  treatment_id uuid NOT NULL REFERENCES public.aligner_treatments(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  device_type text NOT NULL DEFAULT 'aligner'
    CHECK (device_type IN ('aligner','retainer','splint','model','nightguard')),
  lot_number int NOT NULL CHECK (lot_number >= 1),
  from_aligner int NOT NULL CHECK (from_aligner >= 1),
  to_aligner int NOT NULL CHECK (to_aligner >= from_aligner),
  arch text NOT NULL CHECK (arch IN ('upper','lower','both')),
  production_job_id uuid REFERENCES public.production_jobs(id) ON DELETE SET NULL,
  shipment_id uuid REFERENCES public.shipments(id) ON DELETE SET NULL,
  external_vendor_name text,
  external_vendor_email text,
  external_vendor_message_id uuid,           -- references communications.id (loose)
  approval_required boolean NOT NULL DEFAULT false,
  approval_requested_at timestamptz,
  approval_requested_by uuid,
  approved_at timestamptz,
  approved_by uuid,
  status text NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned','awaiting_approval','approved','in_production',
                      'ready_dispatch','shipped','delivered','acknowledged',
                      'handed_over','completed','cancelled')),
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
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (treatment_id, lot_number)
);

CREATE INDEX idx_aligner_lots_patient ON public.aligner_lots(patient_id, status);
CREATE INDEX idx_aligner_lots_treatment ON public.aligner_lots(treatment_id, lot_number);
CREATE INDEX idx_aligner_lots_job ON public.aligner_lots(production_job_id) WHERE production_job_id IS NOT NULL;
CREATE INDEX idx_aligner_lots_shipment ON public.aligner_lots(shipment_id) WHERE shipment_id IS NOT NULL;
CREATE INDEX idx_aligner_lots_open ON public.aligner_lots(status) WHERE status NOT IN ('completed','cancelled','handed_over');

ALTER TABLE public.aligner_lots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "lots readable by patient access"
  ON public.aligner_lots FOR SELECT
  TO authenticated
  USING (has_role(auth.uid(),'admin'::text) OR can_access_patient(auth.uid(), patient_id));

CREATE POLICY "staff insert lots"
  ON public.aligner_lots FOR INSERT
  TO authenticated
  WITH CHECK (
    has_role(auth.uid(),'admin'::text) OR (
      (has_role(auth.uid(),'doctor'::text) OR has_role(auth.uid(),'coordinator'::text)
       OR has_role(auth.uid(),'production'::text) OR has_role(auth.uid(),'lab'::text)
       OR has_role(auth.uid(),'designer'::text) OR has_role(auth.uid(),'dispatch'::text))
      AND can_access_patient(auth.uid(), patient_id)
    )
  );

CREATE POLICY "staff update lots"
  ON public.aligner_lots FOR UPDATE
  TO authenticated
  USING (
    has_role(auth.uid(),'admin'::text) OR (
      (NOT has_role(auth.uid(),'patient'::text))
      AND can_access_patient(auth.uid(), patient_id)
    )
  );

CREATE POLICY "admin delete lots"
  ON public.aligner_lots FOR DELETE
  TO authenticated
  USING (has_role(auth.uid(),'admin'::text));

-- updated_at trigger
CREATE TRIGGER trg_aligner_lots_updated_at
BEFORE UPDATE ON public.aligner_lots
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


-- ============================================================================
-- plan_aligner_lots(treatment_id, batch_size) — slices stages into lots
-- ============================================================================
CREATE OR REPLACE FUNCTION public.plan_aligner_lots(
  _treatment_id uuid,
  _batch_size int DEFAULT 7
) RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  t record;
  i int := 1;
  start_n int := 1;
  end_n int;
  created int := 0;
  caller uuid := auth.uid();
  next_lot_no int;
  start_due date;
  end_due date;
BEGIN
  SELECT * INTO t FROM aligner_treatments WHERE id = _treatment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'treatment not found'; END IF;
  IF _batch_size < 1 THEN _batch_size := 7; END IF;

  -- Continue lot numbering from any existing lots
  SELECT COALESCE(MAX(lot_number),0)+1 INTO next_lot_no
  FROM aligner_lots WHERE treatment_id = _treatment_id;

  -- Start slicing from current_aligner_number (skip stages already in lots)
  start_n := GREATEST(t.current_aligner_number,
    COALESCE((SELECT MAX(to_aligner)+1 FROM aligner_lots WHERE treatment_id = _treatment_id), 1));

  WHILE start_n <= t.total_aligners LOOP
    end_n := LEAST(start_n + _batch_size - 1, t.total_aligners);

    SELECT due_date INTO start_due FROM aligner_changes
      WHERE treatment_id = _treatment_id AND aligner_number = start_n;
    SELECT due_date INTO end_due FROM aligner_changes
      WHERE treatment_id = _treatment_id AND aligner_number = end_n;

    INSERT INTO aligner_lots (
      treatment_id, patient_id, device_type, lot_number, from_aligner, to_aligner,
      arch, status, eta_ship_date, eta_delivery_date, created_by
    ) VALUES (
      _treatment_id, t.patient_id, 'aligner', next_lot_no, start_n, end_n,
      t.arch,
      CASE WHEN next_lot_no = 1 THEN 'approved' ELSE 'planned' END,
      start_due - INTERVAL '7 days',  -- ship 7 days before patient needs it
      start_due - INTERVAL '2 days',
      caller
    );

    next_lot_no := next_lot_no + 1;
    start_n := end_n + 1;
    created := created + 1;
  END LOOP;

  RETURN created;
END $$;

GRANT EXECUTE ON FUNCTION public.plan_aligner_lots(uuid, int) TO authenticated;


-- ============================================================================
-- Auto-plan lots whenever a new treatment is created
-- ============================================================================
CREATE OR REPLACE FUNCTION public.tg_auto_plan_lots_on_treatment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM plan_aligner_lots(NEW.id, 7);
  RETURN NEW;
END $$;

CREATE TRIGGER trg_auto_plan_lots_on_treatment
AFTER INSERT ON public.aligner_treatments
FOR EACH ROW EXECUTE FUNCTION public.tg_auto_plan_lots_on_treatment();


-- ============================================================================
-- request_lot_production — called when patient is 2 stages from end of current lot
-- Marks lot awaiting_approval and emits an event so stakeholders are notified.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.tg_aligner_change_lot_advance()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  current_lot record;
  next_lot record;
  t record;
BEGIN
  -- only fire on confirmation transition
  IF NEW.confirmed_at IS NULL OR (OLD.confirmed_at IS NOT NULL) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO t FROM aligner_treatments WHERE id = NEW.treatment_id;
  IF NOT FOUND OR t.status <> 'active' THEN RETURN NEW; END IF;

  -- Update current_aligner_number cursor on the treatment
  UPDATE aligner_treatments
     SET current_aligner_number = GREATEST(current_aligner_number, NEW.aligner_number + 1)
   WHERE id = NEW.treatment_id;

  -- Find current lot (containing the just-confirmed aligner)
  SELECT * INTO current_lot FROM aligner_lots
   WHERE treatment_id = NEW.treatment_id
     AND NEW.aligner_number BETWEEN from_aligner AND to_aligner
   LIMIT 1;
  IF NOT FOUND THEN RETURN NEW; END IF;

  -- If patient is at to_aligner - 2 (or later), trigger next lot
  IF NEW.aligner_number < current_lot.to_aligner - 2 THEN
    RETURN NEW;
  END IF;

  -- Find the next planned lot
  SELECT * INTO next_lot FROM aligner_lots
   WHERE treatment_id = NEW.treatment_id
     AND lot_number = current_lot.lot_number + 1
     AND status = 'planned'
   LIMIT 1;
  IF NOT FOUND THEN RETURN NEW; END IF;

  -- Flip to awaiting_approval and emit event for stakeholder confirmation
  UPDATE aligner_lots
     SET status = 'awaiting_approval',
         approval_required = true,
         approval_requested_at = now()
   WHERE id = next_lot.id;

  PERFORM public.emit_event(
    'aligner_lot.production_due',
    'aligner_lot',
    next_lot.id,
    next_lot.patient_id,
    jsonb_build_object(
      'treatment_id', next_lot.treatment_id,
      'lot_number', next_lot.lot_number,
      'from_aligner', next_lot.from_aligner,
      'to_aligner', next_lot.to_aligner,
      'arch', next_lot.arch,
      'eta_ship_date', next_lot.eta_ship_date,
      'trigger_aligner', NEW.aligner_number
    ),
    NULL
  );

  RETURN NEW;
END $$;

CREATE TRIGGER trg_aligner_change_lot_advance
AFTER UPDATE OF confirmed_at ON public.aligner_changes
FOR EACH ROW EXECUTE FUNCTION public.tg_aligner_change_lot_advance();


-- ============================================================================
-- approve_lot_production — RPC: stakeholder approves and (optionally) creates job
-- ============================================================================
CREATE OR REPLACE FUNCTION public.approve_lot_production(
  _lot_id uuid,
  _vendor_name text DEFAULT NULL,
  _vendor_email text DEFAULT NULL,
  _vendor_message text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  lot record;
  t record;
  new_job_id uuid;
  comm_id uuid;
  caller uuid := auth.uid();
BEGIN
  SELECT * INTO lot FROM aligner_lots WHERE id = _lot_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'lot not found'; END IF;
  IF lot.status NOT IN ('planned','awaiting_approval','approved') THEN
    RAISE EXCEPTION 'lot status % cannot be approved', lot.status;
  END IF;

  -- Permission gate
  IF NOT (
    has_role(caller,'admin') OR has_role(caller,'doctor')
    OR has_role(caller,'coordinator') OR has_role(caller,'production')
    OR has_role(caller,'lab')
  ) THEN
    RAISE EXCEPTION 'not authorised to approve production';
  END IF;

  SELECT * INTO t FROM aligner_treatments WHERE id = lot.treatment_id;

  -- Create production job
  INSERT INTO production_jobs (
    treatment_plan_id, phase_id, patient_id, job_type, arch, stage_count,
    status, current_stage, clinical_notes, due_date, created_by
  ) VALUES (
    t.plan_id,
    (SELECT phase_id FROM treatment_plans WHERE id = t.plan_id),
    lot.patient_id, 'aligner', lot.arch,
    (lot.to_aligner - lot.from_aligner + 1),
    'in_progress', 'queued',
    format('Lot %s · aligners %s–%s · %s', lot.lot_number, lot.from_aligner, lot.to_aligner, lot.arch),
    lot.eta_ship_date, caller
  ) RETURNING id INTO new_job_id;

  INSERT INTO production_stages (job_id, stage_name, stage_order, status, started_at)
  SELECT new_job_id, s, ord, CASE WHEN ord=0 THEN 'in_progress' ELSE 'pending' END,
         CASE WHEN ord=0 THEN now() ELSE NULL END
  FROM unnest(ARRAY['queued','in_progress','qc','ready_dispatch','dispatched','delivered']) WITH ORDINALITY AS s(s, ord_one),
       LATERAL (SELECT (ord_one - 1)::int AS ord) o;

  -- If external vendor — log a communications row to the chat (acts as the email-out audit)
  IF _vendor_email IS NOT NULL AND length(_vendor_email) > 0 THEN
    INSERT INTO communications (
      sender_id, content, message, type, related_type, related_id, subject, recipient_ids
    ) VALUES (
      caller,
      COALESCE(_vendor_message,
        format('Please manufacture aligner lot %s (stages %s–%s, %s arch) for patient project %s. ETA ship by %s.',
          lot.lot_number, lot.from_aligner, lot.to_aligner, lot.arch, lot.patient_id, lot.eta_ship_date)),
      COALESCE(_vendor_message, 'External vendor production request'),
      'external',
      'aligner_lot', _lot_id::text,
      format('Production request — Lot %s · %s', lot.lot_number, lot.arch),
      to_jsonb(ARRAY[_vendor_email])
    ) RETURNING id INTO comm_id;
  END IF;

  UPDATE aligner_lots
     SET status = 'in_production',
         production_job_id = new_job_id,
         approved_at = now(),
         approved_by = caller,
         external_vendor_name = COALESCE(_vendor_name, external_vendor_name),
         external_vendor_email = COALESCE(_vendor_email, external_vendor_email),
         external_vendor_message_id = COALESCE(comm_id, external_vendor_message_id)
   WHERE id = _lot_id;

  PERFORM public.emit_event(
    'aligner_lot.production_started',
    'aligner_lot', _lot_id, lot.patient_id,
    jsonb_build_object(
      'lot_number', lot.lot_number, 'job_id', new_job_id,
      'external_vendor', _vendor_email IS NOT NULL,
      'vendor_email', _vendor_email
    ),
    NULL
  );

  RETURN new_job_id;
END $$;

GRANT EXECUTE ON FUNCTION public.approve_lot_production(uuid, text, text, text) TO authenticated;


-- ============================================================================
-- Sync lot status from production_job stage changes
-- ============================================================================
CREATE OR REPLACE FUNCTION public.tg_production_job_to_lot()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  lot record;
  new_status text;
BEGIN
  IF NEW.current_stage IS NULL OR NEW.current_stage = COALESCE(OLD.current_stage,'') THEN
    RETURN NEW;
  END IF;
  SELECT * INTO lot FROM aligner_lots WHERE production_job_id = NEW.id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  new_status := CASE NEW.current_stage
    WHEN 'ready_dispatch' THEN 'ready_dispatch'
    WHEN 'dispatched' THEN 'shipped'
    WHEN 'delivered' THEN 'delivered'
    ELSE NULL
  END;

  IF new_status IS NULL THEN RETURN NEW; END IF;
  IF lot.status = new_status THEN RETURN NEW; END IF;

  UPDATE aligner_lots
     SET status = new_status,
         shipped_at = CASE WHEN new_status = 'shipped' AND shipped_at IS NULL THEN now() ELSE shipped_at END,
         delivered_at = CASE WHEN new_status = 'delivered' AND delivered_at IS NULL THEN now() ELSE delivered_at END
   WHERE id = lot.id;

  PERFORM public.emit_event(
    'aligner_lot.' || new_status,
    'aligner_lot', lot.id, lot.patient_id,
    jsonb_build_object('lot_number', lot.lot_number, 'job_id', NEW.id, 'stage', NEW.current_stage),
    NULL
  );
  RETURN NEW;
END $$;

CREATE TRIGGER trg_production_job_to_lot
AFTER UPDATE OF current_stage ON public.production_jobs
FOR EACH ROW EXECUTE FUNCTION public.tg_production_job_to_lot();


-- ============================================================================
-- Sync lot.shipment_id when a shipment is created that includes the lot's job
-- ============================================================================
CREATE OR REPLACE FUNCTION public.tg_shipment_link_to_lot()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.job_ids IS NULL OR array_length(NEW.job_ids,1) IS NULL THEN RETURN NEW; END IF;
  UPDATE aligner_lots
     SET shipment_id = NEW.id,
         status = CASE WHEN status NOT IN ('delivered','acknowledged','handed_over','completed','cancelled')
                       THEN 'shipped' ELSE status END,
         shipped_at = COALESCE(shipped_at, now())
   WHERE production_job_id = ANY(NEW.job_ids)
     AND (shipment_id IS NULL OR shipment_id = NEW.id);
  RETURN NEW;
END $$;

CREATE TRIGGER trg_shipment_link_to_lot
AFTER INSERT ON public.shipments
FOR EACH ROW EXECUTE FUNCTION public.tg_shipment_link_to_lot();


-- ============================================================================
-- acknowledge_lot_receipt + handover_lot — clinic-side actions
-- ============================================================================
CREATE OR REPLACE FUNCTION public.acknowledge_lot_receipt(_lot_id uuid, _notes text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE lot record; caller uuid := auth.uid();
BEGIN
  SELECT * INTO lot FROM aligner_lots WHERE id = _lot_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'lot not found'; END IF;
  IF lot.status NOT IN ('shipped','delivered') THEN
    RAISE EXCEPTION 'lot status % cannot be acknowledged', lot.status;
  END IF;
  UPDATE aligner_lots SET status='acknowledged', acknowledged_at=now(), acknowledged_by=caller,
    notes = CASE WHEN _notes IS NOT NULL THEN COALESCE(notes||E'\n','')||_notes ELSE notes END
   WHERE id = _lot_id;
  PERFORM public.emit_event('aligner_lot.acknowledged','aligner_lot',_lot_id,lot.patient_id,
    jsonb_build_object('lot_number',lot.lot_number,'by',caller),NULL);
END $$;

CREATE OR REPLACE FUNCTION public.handover_lot(_lot_id uuid, _notes text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE lot record; caller uuid := auth.uid();
BEGIN
  SELECT * INTO lot FROM aligner_lots WHERE id = _lot_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'lot not found'; END IF;
  IF lot.status NOT IN ('acknowledged','delivered') THEN
    RAISE EXCEPTION 'lot status % cannot be handed over', lot.status;
  END IF;
  UPDATE aligner_lots SET status='handed_over', handed_over_at=now(), handed_over_by=caller,
    notes = CASE WHEN _notes IS NOT NULL THEN COALESCE(notes||E'\n','')||_notes ELSE notes END
   WHERE id = _lot_id;
  PERFORM public.emit_event('aligner_lot.handed_over','aligner_lot',_lot_id,lot.patient_id,
    jsonb_build_object('lot_number',lot.lot_number,'by',caller),NULL);
END $$;

GRANT EXECUTE ON FUNCTION public.acknowledge_lot_receipt(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.handover_lot(uuid,text) TO authenticated;


-- ============================================================================
-- Cancel future lots when a treatment is superseded
-- ============================================================================
CREATE OR REPLACE FUNCTION public.tg_treatment_supersede_cancel_lots()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'superseded' AND OLD.status <> 'superseded' THEN
    UPDATE aligner_lots
       SET status = 'cancelled'
     WHERE treatment_id = NEW.id
       AND status IN ('planned','awaiting_approval','approved');
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_treatment_supersede_cancel_lots
AFTER UPDATE OF status ON public.aligner_treatments
FOR EACH ROW EXECUTE FUNCTION public.tg_treatment_supersede_cancel_lots();


-- ============================================================================
-- Patient ledger trigger — every lot transition becomes a patient_notes entry
-- ============================================================================
CREATE OR REPLACE FUNCTION public.tg_lot_state_to_note()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE actor uuid; body text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    actor := COALESCE(NEW.created_by, auth.uid());
    body := format('Lot %s planned: aligners %s–%s (%s arch). ETA ship %s.',
      NEW.lot_number, NEW.from_aligner, NEW.to_aligner, NEW.arch, COALESCE(NEW.eta_ship_date::text,'TBD'));
  ELSIF TG_OP = 'UPDATE' AND NEW.status <> OLD.status THEN
    actor := COALESCE(
      CASE NEW.status
        WHEN 'approved' THEN NEW.approved_by
        WHEN 'in_production' THEN NEW.approved_by
        WHEN 'acknowledged' THEN NEW.acknowledged_by
        WHEN 'handed_over' THEN NEW.handed_over_by
        ELSE NULL END,
      auth.uid());
    body := format('Lot %s: %s → %s%s',
      NEW.lot_number, OLD.status, NEW.status,
      CASE WHEN NEW.external_vendor_name IS NOT NULL AND NEW.status = 'in_production'
           THEN format(' (external vendor: %s)', NEW.external_vendor_name) ELSE '' END);
  ELSE
    RETURN NEW;
  END IF;

  INSERT INTO patient_notes (patient_id, author_id, source, source_ref_id, body, tags)
  VALUES (NEW.patient_id, actor, 'aligner_lot', NEW.id, body,
          jsonb_build_object('lot_number', NEW.lot_number, 'arch', NEW.arch));
  RETURN NEW;
END $$;

CREATE TRIGGER tg_lot_state_to_note
AFTER INSERT OR UPDATE OF status ON public.aligner_lots
FOR EACH ROW EXECUTE FUNCTION public.tg_lot_state_to_note();


-- ============================================================================
-- Event reactions for lot lifecycle
-- ============================================================================
INSERT INTO event_reactions (event_type, name, handler, run_order, is_active, is_critical, config, description) VALUES
('aligner_lot.production_due', 'notify_lot_production_due', 'notify_lot_stakeholders', 10, true, false,
 jsonb_build_object('roles', ARRAY['admin','coordinator','production','lab','doctor'],
                    'title', 'Approval needed: start next aligner lot',
                    'body',  'Patient is 2 stages from end of current lot. Approve to begin production.'),
 'Notify stakeholders that a new lot is awaiting approval'),
('aligner_lot.production_started', 'notify_lot_production_started', 'notify_lot_stakeholders', 10, true, false,
 jsonb_build_object('roles', ARRAY['admin','coordinator','production','lab','doctor','designer'],
                    'title', 'Aligner lot production started',
                    'body',  'A new lot is in production.'),
 'Notify team production has started'),
('aligner_lot.ready_dispatch', 'notify_lot_ready_dispatch', 'notify_lot_stakeholders', 10, true, false,
 jsonb_build_object('roles', ARRAY['admin','dispatch','coordinator'],
                    'title', 'Aligner lot ready for dispatch',
                    'body',  'Production complete. Ready to ship.'),
 'Notify dispatch lot is ready'),
('aligner_lot.shipped', 'notify_lot_shipped', 'notify_lot_stakeholders', 10, true, false,
 jsonb_build_object('roles', ARRAY['admin','doctor','coordinator','customer_agent'],
                    'notify_patient', true,
                    'title', 'Aligner lot shipped',
                    'body',  'Your next aligners are on the way to the clinic.'),
 'Notify clinic + patient lot is shipped'),
('aligner_lot.delivered', 'notify_lot_delivered', 'notify_lot_stakeholders', 10, true, false,
 jsonb_build_object('roles', ARRAY['admin','doctor','coordinator'],
                    'notify_patient', true,
                    'title', 'Aligner lot delivered',
                    'body',  'Lot delivered. Please acknowledge receipt.'),
 'Notify clinic to acknowledge'),
('aligner_lot.acknowledged', 'notify_lot_acknowledged', 'notify_lot_stakeholders', 10, true, false,
 jsonb_build_object('roles', ARRAY['admin','coordinator','dispatch'],
                    'notify_patient', true,
                    'title', 'Aligners ready at the clinic',
                    'body',  'Your next set of aligners is ready for pickup at the clinic.'),
 'Notify patient + ops aligners are ready'),
('aligner_lot.handed_over', 'notify_lot_handed_over', 'notify_lot_stakeholders', 10, true, false,
 jsonb_build_object('roles', ARRAY['admin','doctor','coordinator'],
                    'notify_patient', true,
                    'title', 'Aligner lot handed over',
                    'body',  'Patient has received their aligners.'),
 'Confirm patient handover');


-- ============================================================================
-- Backfill: one lot per existing active treatment covering all stages
-- ============================================================================
DO $$
DECLARE r record; first_due date; last_due date;
BEGIN
  FOR r IN SELECT * FROM aligner_treatments WHERE status IN ('active','paused') LOOP
    IF EXISTS (SELECT 1 FROM aligner_lots WHERE treatment_id = r.id) THEN CONTINUE; END IF;
    SELECT MIN(due_date), MAX(due_date) INTO first_due, last_due
      FROM aligner_changes WHERE treatment_id = r.id;
    INSERT INTO aligner_lots (
      treatment_id, patient_id, device_type, lot_number, from_aligner, to_aligner,
      arch, status, eta_ship_date, eta_delivery_date, created_by, notes
    ) VALUES (
      r.id, r.patient_id, 'aligner', 1, 1, r.total_aligners,
      r.arch,
      CASE WHEN r.current_aligner_number >= r.total_aligners THEN 'handed_over' ELSE 'handed_over' END,
      first_due, first_due, r.created_by,
      'Backfilled lot — pre-existing treatment'
    );
  END LOOP;
END $$;