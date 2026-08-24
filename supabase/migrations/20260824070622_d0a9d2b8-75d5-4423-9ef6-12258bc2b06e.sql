-- 1. Honest initial status for vendor orders (nothing is emailed today)
ALTER TABLE public.vendor_orders DROP CONSTRAINT vendor_orders_status_check;
ALTER TABLE public.vendor_orders ADD CONSTRAINT vendor_orders_status_check
  CHECK (status = ANY (ARRAY['pending_email','ready_to_send','email_sent','acknowledged','in_production','shipped_by_vendor','received','cancelled']));

-- 2. approve_device_lot_production: record the truth — request logged, nothing sent
CREATE OR REPLACE FUNCTION public.approve_device_lot_production(_lot_id uuid, _vendor_name text DEFAULT NULL::text, _vendor_email text DEFAULT NULL::text, _vendor_message text DEFAULT NULL::text, _vendor_entity_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  -- Outsource: create vendor_order + log communication.
  -- HONESTY: no email/message is dispatched here. The order starts 'ready_to_send'
  -- and the communication row states that nothing was sent.
  IF _vendor_name IS NOT NULL THEN
    INSERT INTO public.communications (
      sender_id, sender_name, case_id, subject, message, content,
      related_id, related_type, type
    ) VALUES (
      _uid, COALESCE((SELECT display_name FROM profiles WHERE user_id = _uid), 'Admin'),
      _lot.patient_id,
      'Production request to ' || _vendor_name || ' (not yet sent)',
      '[No message dispatched — external email is not wired yet. Contact the vendor directly, then mark Sent in the tracking panel.] '
        || COALESCE(_vendor_message, 'Please produce ' || _lot.device_type || ' for patient.'),
      COALESCE(_vendor_message, 'Please produce ' || _lot.device_type || ' for patient.'),
      _lot_id::text, 'device_lot', 'vendor_request'
    ) RETURNING id INTO _comm_id;

    INSERT INTO public.vendor_orders (
      lot_kind, lot_id, patient_id, production_job_id,
      vendor_entity_id, vendor_name, vendor_email,
      status, sent_email_communication_id, created_by
    ) VALUES (
      'device_lot', _lot_id, _lot.patient_id, _job_id,
      _vendor_entity_id, _vendor_name, _vendor_email,
      'ready_to_send', _comm_id, _uid
    ) RETURNING id INTO _vendor_id;
  END IF;

  RETURN _job_id;
END $function$;

-- 3. approve_lot_production (aligner twin): same honesty in the logged communication
CREATE OR REPLACE FUNCTION public.approve_lot_production(_lot_id uuid, _vendor_name text DEFAULT NULL::text, _vendor_email text DEFAULT NULL::text, _vendor_message text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  IF NOT (
    has_role(caller,'admin') OR has_role(caller,'doctor')
    OR has_role(caller,'coordinator') OR has_role(caller,'production')
    OR has_role(caller,'lab')
  ) THEN
    RAISE EXCEPTION 'not authorised to approve production';
  END IF;

  SELECT * INTO t FROM aligner_treatments WHERE id = lot.treatment_id;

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

  -- External vendor: log the request. HONESTY: nothing is emailed — the row is an audit log only.
  IF _vendor_email IS NOT NULL AND length(_vendor_email) > 0 THEN
    INSERT INTO communications (
      sender_id, content, message, type, related_type, related_id, subject, recipient_ids
    ) VALUES (
      caller,
      COALESCE(_vendor_message,
        format('Please manufacture aligner lot %s (stages %s–%s, %s arch) for patient project %s. ETA ship by %s.',
          lot.lot_number, lot.from_aligner, lot.to_aligner, lot.arch, lot.patient_id, lot.eta_ship_date)),
      '[No message dispatched — external email is not wired yet. Contact the vendor directly.] '
        || COALESCE(_vendor_message, 'External vendor production request'),
      'external',
      'aligner_lot', _lot_id::text,
      format('Production request — Lot %s · %s (not yet sent)', lot.lot_number, lot.arch),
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
END $function$;

-- 4. Assignments may target vendor records
CREATE OR REPLACE FUNCTION public.sync_user_assignment_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.assignment_type IN ('clinic','doctor','lab','company','vendor') THEN
    IF NEW.assignment_entity_id IS NULL OR TG_OP = 'INSERT'
       OR NEW.assignment_value IS DISTINCT FROM OLD.assignment_value THEN
      NEW.assignment_entity_id := coalesce(
        public.resolve_entity_id(NEW.assignment_type, NEW.assignment_value),
        NEW.assignment_entity_id);
    END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.validate_user_assignment_entity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE t text;
BEGIN
  IF NEW.assignment_entity_id IS NULL THEN RETURN NEW; END IF;
  SELECT entity_type INTO t FROM public.settings_entities WHERE id = NEW.assignment_entity_id;
  IF t IS NULL THEN
    RAISE EXCEPTION 'assignment_entity_id does not reference an existing record';
  END IF;
  IF NEW.assignment_type IN ('clinic','doctor','lab','company','vendor') AND t IS DISTINCT FROM NEW.assignment_type THEN
    RAISE EXCEPTION 'assignment type % cannot point at a % record', NEW.assignment_type, t;
  END IF;
  RETURN NEW;
END $function$;

-- 5. Every new entity gets its Circle immediately (invariant: entity ⇒ circle)
CREATE OR REPLACE FUNCTION public.settings_entities_ensure_circle()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.ensure_entity_circle(NEW.id);
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.settings_entities_ensure_circle() FROM anon, authenticated;

CREATE TRIGGER trg_settings_entities_ensure_circle
  AFTER INSERT ON public.settings_entities
  FOR EACH ROW EXECUTE FUNCTION public.settings_entities_ensure_circle();

-- 6. Restore parity-snapshot counter for signed-in users (aggregate counts only)
GRANT EXECUTE ON FUNCTION public.access_parity_take(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.access_parity_take(text) TO service_role;