-- ============================================================
-- PHASE 1: Financial wiring + RBAC + operational hardening
-- ============================================================

-- ---------- 1. Vendor orders: financial fields ----------
ALTER TABLE public.vendor_orders
  ADD COLUMN IF NOT EXISTS cost_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cost_currency text NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS is_billable boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS client_visible boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS expense_id uuid REFERENCES public.expenses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_vendor_orders_expense ON public.vendor_orders(expense_id) WHERE expense_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_vendor_orders_invoice ON public.vendor_orders(invoice_id) WHERE invoice_id IS NOT NULL;

-- ---------- 2. Shipments: financial fields ----------
ALTER TABLE public.shipments
  ADD COLUMN IF NOT EXISTS shipping_cost numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cost_currency text NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS is_billable boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS client_visible boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS expense_id uuid REFERENCES public.expenses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS patient_id uuid REFERENCES public.patients(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_shipments_expense ON public.shipments(expense_id) WHERE expense_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_shipments_patient ON public.shipments(patient_id) WHERE patient_id IS NOT NULL;

-- ---------- 3. Auto-expense trigger for vendor_orders ----------
CREATE OR REPLACE FUNCTION public.tg_vendor_order_autoexpense()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expense_id uuid;
BEGIN
  -- Cost cleared → soft-delete linked expense
  IF (NEW.cost_amount IS NULL OR NEW.cost_amount = 0) THEN
    IF NEW.expense_id IS NOT NULL THEN
      UPDATE public.expenses
        SET is_deleted = true, updated_at = now()
        WHERE id = NEW.expense_id;
    END IF;
    RETURN NEW;
  END IF;

  -- Cost set → upsert expense
  IF NEW.expense_id IS NULL THEN
    INSERT INTO public.expenses (
      vendor_name, description, amount, currency, category,
      is_billable, visible_to_client, patient_id, user_id, notes
    ) VALUES (
      NEW.vendor_name,
      'Vendor order: ' || NEW.lot_kind || ' (' || NEW.id::text || ')',
      NEW.cost_amount,
      NEW.cost_currency,
      'production_outsource',
      NEW.is_billable,
      NEW.client_visible,
      NEW.patient_id,
      COALESCE(NEW.created_by, auth.uid()),
      NEW.manual_status_notes
    )
    RETURNING id INTO v_expense_id;
    NEW.expense_id := v_expense_id;
  ELSE
    UPDATE public.expenses SET
      vendor_name = NEW.vendor_name,
      amount = NEW.cost_amount,
      currency = NEW.cost_currency,
      is_billable = NEW.is_billable,
      visible_to_client = NEW.client_visible,
      is_deleted = false
    WHERE id = NEW.expense_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_vendor_order_autoexpense ON public.vendor_orders;
CREATE TRIGGER trg_vendor_order_autoexpense
  BEFORE INSERT OR UPDATE OF cost_amount, cost_currency, is_billable, client_visible, vendor_name
  ON public.vendor_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.tg_vendor_order_autoexpense();

-- ---------- 4. Auto-expense trigger for shipments ----------
CREATE OR REPLACE FUNCTION public.tg_shipment_autoexpense()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expense_id uuid;
BEGIN
  IF (NEW.shipping_cost IS NULL OR NEW.shipping_cost = 0) THEN
    IF NEW.expense_id IS NOT NULL THEN
      UPDATE public.expenses SET is_deleted = true WHERE id = NEW.expense_id;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.expense_id IS NULL THEN
    INSERT INTO public.expenses (
      vendor_name, description, amount, currency, category,
      is_billable, visible_to_client, patient_id, user_id, notes
    ) VALUES (
      COALESCE(NEW.courier_name, 'Shipping'),
      'Shipment ' || COALESCE(NEW.tracking_number, NEW.id::text),
      NEW.shipping_cost,
      NEW.cost_currency,
      'shipping',
      NEW.is_billable,
      NEW.client_visible,
      NEW.patient_id,
      COALESCE(NEW.created_by, auth.uid()),
      NEW.notes
    )
    RETURNING id INTO v_expense_id;
    NEW.expense_id := v_expense_id;
  ELSE
    UPDATE public.expenses SET
      vendor_name = COALESCE(NEW.courier_name, 'Shipping'),
      amount = NEW.shipping_cost,
      currency = NEW.cost_currency,
      is_billable = NEW.is_billable,
      visible_to_client = NEW.client_visible,
      is_deleted = false
    WHERE id = NEW.expense_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_shipment_autoexpense ON public.shipments;
CREATE TRIGGER trg_shipment_autoexpense
  BEFORE INSERT OR UPDATE OF shipping_cost, cost_currency, is_billable, client_visible, courier_name, patient_id
  ON public.shipments
  FOR EACH ROW
  EXECUTE FUNCTION public.tg_shipment_autoexpense();

-- ---------- 5. Granular permissions ----------
INSERT INTO public.permissions (module, action, resource, description) VALUES
  ('finance', 'view', 'lot_costs',        'View aggregated cost/margin per device or aligner lot'),
  ('finance', 'view', 'vendor_cost',      'View raw vendor cost amounts on vendor orders'),
  ('production', 'view', 'vendor_identity', 'See actual vendor name (otherwise shown as "External Lab")'),
  ('vendor', 'manage', NULL,              'Create, update, and cancel vendor orders end-to-end')
ON CONFLICT (module, action, COALESCE(resource, '')) DO NOTHING;

-- Grant new perms to admin + accounts roles
INSERT INTO public.role_permissions (role, permission_id)
SELECT 'admin', p.id FROM public.permissions p
WHERE (p.module, p.action, COALESCE(p.resource,'')) IN (
  ('finance','view','lot_costs'),
  ('finance','view','vendor_cost'),
  ('production','view','vendor_identity'),
  ('vendor','manage','')
)
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role, permission_id)
SELECT 'accounts', p.id FROM public.permissions p
WHERE (p.module, p.action, COALESCE(p.resource,'')) IN (
  ('finance','view','lot_costs'),
  ('finance','view','vendor_cost')
)
ON CONFLICT DO NOTHING;

-- Coordinator + production may see vendor identity but NOT cost
INSERT INTO public.role_permissions (role, permission_id)
SELECT r, p.id FROM public.permissions p
CROSS JOIN (VALUES ('coordinator'), ('production'), ('dispatch')) AS roles(r)
WHERE (p.module, p.action, COALESCE(p.resource,'')) = ('production','view','vendor_identity')
ON CONFLICT DO NOTHING;

-- ---------- 6. Link vendor order to invoice ----------
CREATE OR REPLACE FUNCTION public.link_vendor_order_to_invoice(
  p_vendor_order_id uuid,
  p_invoice_id uuid,
  p_unit_price numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vo public.vendor_orders%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_items jsonb;
  v_new_item jsonb;
  v_price numeric;
BEGIN
  IF NOT (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'accounts')) THEN
    RAISE EXCEPTION 'Insufficient privileges to link vendor cost to invoice';
  END IF;

  SELECT * INTO v_vo FROM public.vendor_orders WHERE id = p_vendor_order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vendor order not found'; END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id AND is_deleted = false;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found'; END IF;
  IF v_inv.is_locked THEN RAISE EXCEPTION 'Invoice is locked'; END IF;

  v_price := COALESCE(p_unit_price, v_vo.cost_amount);
  v_items := COALESCE(v_inv.items, '[]'::jsonb);

  v_new_item := jsonb_build_object(
    'id', gen_random_uuid()::text,
    'description', 'Vendor: ' || v_vo.vendor_name || ' (' || v_vo.lot_kind || ')',
    'quantity', 1,
    'unit_price', v_price,
    'amount', v_price,
    'source', 'vendor_order',
    'vendor_order_id', v_vo.id::text
  );

  UPDATE public.invoices
     SET items = v_items || jsonb_build_array(v_new_item),
         amount_usd = COALESCE(amount_usd, 0) + v_price,
         balance_due = COALESCE(balance_due, 0) + v_price,
         updated_at = now()
   WHERE id = p_invoice_id;

  UPDATE public.vendor_orders
     SET invoice_id = p_invoice_id,
         is_billable = true,
         updated_at = now()
   WHERE id = p_vendor_order_id;

  RETURN jsonb_build_object('success', true, 'invoice_id', p_invoice_id, 'amount', v_price);
END;
$$;

-- ---------- 7. Cancel vendor order ----------
CREATE OR REPLACE FUNCTION public.cancel_vendor_order(
  p_vendor_order_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vo public.vendor_orders%ROWTYPE;
BEGIN
  IF NOT (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'coordinator') OR has_role(auth.uid(),'production')) THEN
    RAISE EXCEPTION 'Insufficient privileges to cancel vendor order';
  END IF;

  SELECT * INTO v_vo FROM public.vendor_orders WHERE id = p_vendor_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vendor order not found'; END IF;
  IF v_vo.status IN ('received','cancelled') THEN
    RAISE EXCEPTION 'Cannot cancel a vendor order with status %', v_vo.status;
  END IF;

  UPDATE public.vendor_orders
     SET status = 'cancelled',
         manual_status_notes = COALESCE(manual_status_notes, '') ||
           E'\nCancelled at ' || now()::text || COALESCE(' — ' || p_reason, ''),
         updated_at = now()
   WHERE id = p_vendor_order_id;

  -- Reset lot back to awaiting_approval
  IF v_vo.lot_kind = 'device_lot' THEN
    UPDATE public.device_lots
       SET status = 'awaiting_approval', updated_at = now()
     WHERE id = v_vo.lot_id AND status NOT IN ('completed','cancelled','handed_over');
  END IF;

  -- Soft-delete the auto-expense
  IF v_vo.expense_id IS NOT NULL THEN
    UPDATE public.expenses SET is_deleted = true WHERE id = v_vo.expense_id;
  END IF;

  RETURN jsonb_build_object('success', true);
END;
$$;

-- ---------- 8. Supersede device lot (refinements) ----------
CREATE OR REPLACE FUNCTION public.supersede_device_lot(
  p_lot_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lot public.device_lots%ROWTYPE;
  v_new_id uuid;
BEGIN
  IF NOT (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'coordinator') OR has_role(auth.uid(),'production')) THEN
    RAISE EXCEPTION 'Insufficient privileges';
  END IF;

  SELECT * INTO v_lot FROM public.device_lots WHERE id = p_lot_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lot not found'; END IF;

  INSERT INTO public.device_lots (
    patient_id, case_request_id, production_job_id, device_type, device_subtype,
    quantity, arch, status, approval_required, notes, created_by
  ) VALUES (
    v_lot.patient_id, v_lot.case_request_id, v_lot.production_job_id, v_lot.device_type, v_lot.device_subtype,
    v_lot.quantity, v_lot.arch, 'planned', v_lot.approval_required,
    'Supersedes lot ' || v_lot.id::text || COALESCE(' — ' || p_reason, ''),
    auth.uid()
  ) RETURNING id INTO v_new_id;

  UPDATE public.device_lots
     SET status = 'cancelled',
         notes = COALESCE(notes,'') || E'\nSuperseded by ' || v_new_id::text,
         updated_at = now()
   WHERE id = p_lot_id;

  RETURN v_new_id;
END;
$$;

-- ---------- 9. Unified financial view ----------
CREATE OR REPLACE VIEW public.v_lot_financials
WITH (security_invoker = true) AS
SELECT
  dl.id AS lot_id,
  'device_lot'::text AS lot_kind,
  dl.patient_id,
  dl.device_type,
  dl.status AS lot_status,
  COALESCE(SUM(vo.cost_amount) FILTER (WHERE vo.status <> 'cancelled'), 0) AS vendor_cost_total,
  COALESCE(s.shipping_cost, 0) AS shipping_cost_total,
  COALESCE(inv.invoice_total, 0) AS invoice_revenue_total,
  COALESCE(inv.invoice_total, 0)
    - COALESCE(SUM(vo.cost_amount) FILTER (WHERE vo.status <> 'cancelled'), 0)
    - COALESCE(s.shipping_cost, 0) AS margin
FROM public.device_lots dl
LEFT JOIN public.vendor_orders vo
  ON vo.lot_kind = 'device_lot' AND vo.lot_id = dl.id
LEFT JOIN public.shipments s ON s.id = dl.shipment_id
LEFT JOIN LATERAL (
  SELECT SUM(i.amount_usd) AS invoice_total
  FROM public.invoices i
  WHERE i.patient_id = dl.patient_id AND i.is_deleted = false
) inv ON true
GROUP BY dl.id, s.shipping_cost, inv.invoice_total;

GRANT SELECT ON public.v_lot_financials TO authenticated;

-- ---------- 10. Backfill existing zero-cost rows (no-op safe) ----------
UPDATE public.vendor_orders SET cost_amount = 0 WHERE cost_amount IS NULL;
UPDATE public.shipments SET shipping_cost = 0 WHERE shipping_cost IS NULL;