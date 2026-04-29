-- Phase 2: vendor performance view + lot inbox journey steps
-- Safe, additive only. No destructive changes.

-- 1. Vendor performance view ------------------------------------------------
CREATE OR REPLACE VIEW public.v_vendor_performance
WITH (security_invoker = true) AS
SELECT
  vo.vendor_entity_id,
  COALESCE(vo.vendor_name, 'External Lab') AS vendor_name,
  COUNT(*) FILTER (WHERE vo.status <> 'cancelled')                AS total_orders,
  COUNT(*) FILTER (WHERE vo.status = 'received')                  AS received_orders,
  COUNT(*) FILTER (WHERE vo.status = 'cancelled')                 AS cancelled_orders,
  COUNT(*) FILTER (WHERE vo.ack_received_at IS NOT NULL)          AS acknowledged_orders,
  -- Avg ack time in hours (only where acked)
  ROUND(AVG(EXTRACT(EPOCH FROM (vo.ack_received_at - vo.created_at)) / 3600.0)
        FILTER (WHERE vo.ack_received_at IS NOT NULL)::numeric, 1) AS avg_ack_hours,
  -- On-time delivery rate (received_at <= expected_arrival_date)
  ROUND(
    100.0 * COUNT(*) FILTER (
      WHERE vo.status = 'received'
        AND vo.expected_arrival_date IS NOT NULL
        AND vo.received_at::date <= vo.expected_arrival_date
    )::numeric
    / NULLIF(COUNT(*) FILTER (
      WHERE vo.status = 'received' AND vo.expected_arrival_date IS NOT NULL
    ), 0),
    1
  ) AS on_time_pct,
  COALESCE(SUM(vo.cost_amount) FILTER (WHERE vo.status <> 'cancelled'), 0) AS total_spend,
  MAX(vo.created_at) AS last_order_at
FROM public.vendor_orders vo
GROUP BY vo.vendor_entity_id, vo.vendor_name;

GRANT SELECT ON public.v_vendor_performance TO authenticated;

COMMENT ON VIEW public.v_vendor_performance IS
  'Vendor performance metrics. RLS via security_invoker on vendor_orders. Surface only to roles with finance.view.vendor_cost.';

-- 2. Inbox steps for vendor orders ---------------------------------------
-- When a vendor order is created, attach a follow-up step to the patient's
-- active journey so it appears in /inbox/next for the assigned coordinator.

CREATE OR REPLACE FUNCTION public.tg_vendor_order_inbox_step()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_journey_id uuid;
  v_due timestamptz;
BEGIN
  -- Only on insert of new vendor orders that are awaiting action
  IF TG_OP <> 'INSERT' THEN RETURN NEW; END IF;
  IF NEW.patient_id IS NULL THEN RETURN NEW; END IF;

  -- Find an open journey for this patient (any kind). If none, skip.
  SELECT id INTO v_journey_id
  FROM public.journeys
  WHERE patient_id = NEW.patient_id
    AND status IN ('active','in_progress','open')
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_journey_id IS NULL THEN RETURN NEW; END IF;

  -- 48h SLA for vendor acknowledgement
  v_due := COALESCE(NEW.expected_arrival_date::timestamptz, NEW.created_at + interval '48 hours');

  INSERT INTO public.journey_steps (
    journey_id, seq, title, description, status, assigned_to, due_at, metadata
  ) VALUES (
    v_journey_id,
    COALESCE((SELECT MAX(seq) FROM public.journey_steps WHERE journey_id = v_journey_id), 0) + 1,
    'Follow up vendor: ' || COALESCE(NEW.vendor_name, 'External Lab'),
    'Confirm acknowledgement and ETA for ' || COALESCE(NEW.lot_kind, 'lot'),
    'pending',
    NEW.created_by,
    v_due,
    jsonb_build_object(
      'vendor_order_id', NEW.id,
      'lot_id', NEW.lot_id,
      'lot_kind', NEW.lot_kind,
      'event', 'vendor_order.follow_up'
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_vendor_order_inbox_step ON public.vendor_orders;
CREATE TRIGGER trg_vendor_order_inbox_step
AFTER INSERT ON public.vendor_orders
FOR EACH ROW EXECUTE FUNCTION public.tg_vendor_order_inbox_step();

-- 3. Auto-complete the inbox step when ack is received -------------------
CREATE OR REPLACE FUNCTION public.tg_vendor_order_close_step()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.ack_received_at IS NOT NULL AND OLD.ack_received_at IS NULL THEN
    UPDATE public.journey_steps
       SET status = 'completed',
           completed_at = now(),
           updated_at = now()
     WHERE status = 'pending'
       AND metadata->>'vendor_order_id' = NEW.id::text;
  END IF;
  IF NEW.status = 'cancelled' AND OLD.status <> 'cancelled' THEN
    UPDATE public.journey_steps
       SET status = 'cancelled',
           completed_at = now(),
           updated_at = now()
     WHERE status = 'pending'
       AND metadata->>'vendor_order_id' = NEW.id::text;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_vendor_order_close_step ON public.vendor_orders;
CREATE TRIGGER trg_vendor_order_close_step
AFTER UPDATE ON public.vendor_orders
FOR EACH ROW EXECUTE FUNCTION public.tg_vendor_order_close_step();

-- 4. RPC for bulk lot actions (single round-trip, audit-safe) ------------
CREATE OR REPLACE FUNCTION public.bulk_update_device_lot_status(
  p_lot_ids uuid[],
  p_status  text,
  p_reason  text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer := 0;
  v_caller uuid := auth.uid();
  v_allowed_statuses text[] := ARRAY['approved','cancelled','planned','awaiting_approval'];
BEGIN
  IF NOT (p_status = ANY(v_allowed_statuses)) THEN
    RAISE EXCEPTION 'Status % not allowed for bulk update', p_status;
  END IF;
  -- Permission: admin OR has production.edit
  IF NOT (
    has_role(v_caller, 'admin'::app_role)
    OR has_permission(v_caller, 'production', 'edit', NULL)
  ) THEN
    RAISE EXCEPTION 'Not authorized for bulk lot updates';
  END IF;

  WITH upd AS (
    UPDATE public.device_lots
       SET status = p_status,
           updated_at = now()
     WHERE id = ANY(p_lot_ids)
       AND status <> p_status
    RETURNING id, patient_id
  )
  SELECT COUNT(*) INTO v_count FROM upd;

  -- Single audit row capturing the batch
  INSERT INTO public.audit_logs (
    action, target_type, target_id, user_id, details, severity
  )
  SELECT
    'bulk_status_change',
    'device_lot',
    unnest(p_lot_ids),
    v_caller,
    jsonb_build_object('new_status', p_status, 'reason', p_reason, 'batch_size', v_count),
    'info'
  ;

  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.bulk_update_device_lot_status(uuid[], text, text) TO authenticated;