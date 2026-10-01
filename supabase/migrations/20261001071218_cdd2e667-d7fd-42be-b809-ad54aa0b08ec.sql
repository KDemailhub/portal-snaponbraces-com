-- Materials / consumables purchase requests with HoD approval gate.
-- Patient lab work (vendor_orders) is pre-approved and intentionally NOT routed here.

CREATE TABLE public.purchase_requests (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  request_no text,
  status text NOT NULL DEFAULT 'draft',
  urgency text NOT NULL DEFAULT 'normal',
  supplier text,
  purpose text,
  requester_note text,
  currency text NOT NULL DEFAULT 'USD',
  fx_rate numeric,
  estimated_total numeric NOT NULL DEFAULT 0,
  estimated_total_usd numeric,
  org_id uuid REFERENCES public.organisations(id) ON DELETE SET NULL,
  requested_by uuid,
  submitted_at timestamptz,
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  ordered_by uuid,
  ordered_at timestamptz,
  received_by uuid,
  received_at timestamptz,
  is_deleted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchase_requests_status_chk CHECK (status IN ('draft','pending_approval','changes_requested','approved','rejected','ordered','received','cancelled')),
  CONSTRAINT purchase_requests_urgency_chk CHECK (urgency IN ('low','normal','high','urgent'))
);

CREATE TABLE public.purchase_request_lines (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  request_id uuid NOT NULL REFERENCES public.purchase_requests(id) ON DELETE CASCADE,
  item_id uuid REFERENCES public.inventory_items(id) ON DELETE SET NULL,
  item_name text NOT NULL,
  category text NOT NULL DEFAULT 'consumable',
  unit text NOT NULL DEFAULT 'pcs',
  qty numeric NOT NULL DEFAULT 1,
  unit_cost numeric NOT NULL DEFAULT 0,
  line_total numeric NOT NULL DEFAULT 0,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX purchase_requests_status_idx ON public.purchase_requests(status) WHERE is_deleted = false;
CREATE INDEX purchase_requests_requested_by_idx ON public.purchase_requests(requested_by);
CREATE INDEX purchase_request_lines_request_idx ON public.purchase_request_lines(request_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.purchase_requests TO authenticated;
GRANT ALL ON public.purchase_requests TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.purchase_request_lines TO authenticated;
GRANT ALL ON public.purchase_request_lines TO service_role;

ALTER TABLE public.purchase_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_request_lines ENABLE ROW LEVEL SECURITY;

-- Who may approve: admins (HoD) or explicit inventory approve permission.
CREATE OR REPLACE FUNCTION public.can_approve_purchase(_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_role(_user, 'admin')
      OR public.has_permission(_user, 'inventory', 'approve');
$$;

CREATE POLICY "purchase_requests_select" ON public.purchase_requests
  FOR SELECT TO authenticated
  USING (requested_by = auth.uid() OR public.can_approve_purchase(auth.uid()));

CREATE POLICY "purchase_requests_insert" ON public.purchase_requests
  FOR INSERT TO authenticated
  WITH CHECK (requested_by = auth.uid() AND status IN ('draft','pending_approval'));

CREATE POLICY "purchase_requests_update_own" ON public.purchase_requests
  FOR UPDATE TO authenticated
  USING (requested_by = auth.uid() AND status IN ('draft','pending_approval','changes_requested'))
  WITH CHECK (requested_by = auth.uid());

CREATE POLICY "purchase_requests_update_approver" ON public.purchase_requests
  FOR UPDATE TO authenticated
  USING (public.can_approve_purchase(auth.uid()))
  WITH CHECK (public.can_approve_purchase(auth.uid()));

CREATE POLICY "purchase_requests_delete_own_draft" ON public.purchase_requests
  FOR DELETE TO authenticated
  USING ((requested_by = auth.uid() AND status = 'draft') OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "purchase_request_lines_select" ON public.purchase_request_lines
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.purchase_requests r
    WHERE r.id = request_id
      AND (r.requested_by = auth.uid() OR public.can_approve_purchase(auth.uid()))
  ));

CREATE POLICY "purchase_request_lines_write" ON public.purchase_request_lines
  FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.purchase_requests r
    WHERE r.id = request_id
      AND (r.requested_by = auth.uid() OR public.can_approve_purchase(auth.uid()))
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.purchase_requests r
    WHERE r.id = request_id
      AND (r.requested_by = auth.uid() OR public.can_approve_purchase(auth.uid()))
  ));

CREATE TRIGGER purchase_requests_set_updated_at
  BEFORE UPDATE ON public.purchase_requests
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Guard: nobody may self-approve outside the gate, and approval requires a pending request.
CREATE OR REPLACE FUNCTION public.purchase_request_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status IN ('approved','rejected','changes_requested') THEN
      IF NOT public.can_approve_purchase(auth.uid()) THEN
        RAISE EXCEPTION 'Only a head of department or admin can decide a purchase request';
      END IF;
      IF OLD.status <> 'pending_approval' THEN
        RAISE EXCEPTION 'Only a request awaiting approval can be decided (current: %)', OLD.status;
      END IF;
      NEW.decided_by := auth.uid();
      NEW.decided_at := now();
    END IF;
    IF NEW.status = 'pending_approval' AND OLD.status IN ('draft','changes_requested') THEN
      NEW.submitted_at := now();
    END IF;
    IF NEW.status = 'ordered' THEN
      IF OLD.status <> 'approved' THEN
        RAISE EXCEPTION 'A purchase must be approved before it is ordered';
      END IF;
      NEW.ordered_by := auth.uid();
      NEW.ordered_at := now();
    END IF;
    IF NEW.status = 'received' THEN
      IF OLD.status NOT IN ('approved','ordered') THEN
        RAISE EXCEPTION 'Only an approved or ordered purchase can be received';
      END IF;
      NEW.received_by := auth.uid();
      NEW.received_at := now();
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER purchase_request_guard_trg
  BEFORE UPDATE ON public.purchase_requests
  FOR EACH ROW EXECUTE FUNCTION public.purchase_request_guard();

-- Receiving a purchase raises stock for every linked item and logs the movement.
CREATE OR REPLACE FUNCTION public.receive_purchase_request(_request_id uuid, _notes text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.purchase_requests;
  l record;
  applied int := 0;
BEGIN
  SELECT * INTO r FROM public.purchase_requests WHERE id = _request_id;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Purchase request not found'; END IF;
  IF NOT (r.requested_by = auth.uid() OR public.can_approve_purchase(auth.uid())
          OR public.has_permission(auth.uid(), 'inventory', 'edit')) THEN
    RAISE EXCEPTION 'Not allowed to receive this purchase';
  END IF;
  IF r.status NOT IN ('approved','ordered') THEN
    RAISE EXCEPTION 'Only an approved or ordered purchase can be received';
  END IF;

  FOR l IN SELECT * FROM public.purchase_request_lines WHERE request_id = _request_id LOOP
    IF l.item_id IS NOT NULL THEN
      UPDATE public.inventory_items
         SET current_stock = COALESCE(current_stock, 0) + l.qty
       WHERE id = l.item_id;
      INSERT INTO public.inventory_transactions (item_id, qty, transaction_type, notes, created_by)
      VALUES (l.item_id, l.qty, 'restock',
              COALESCE(_notes, 'Purchase request ' || COALESCE(r.request_no, left(r.id::text, 8))),
              auth.uid());
      applied := applied + 1;
    END IF;
  END LOOP;

  UPDATE public.purchase_requests
     SET status = 'received', decision_note = COALESCE(_notes, decision_note)
   WHERE id = _request_id;

  RETURN jsonb_build_object('ok', true, 'lines_stocked', applied);
END;
$$;

GRANT EXECUTE ON FUNCTION public.receive_purchase_request(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_approve_purchase(uuid) TO authenticated;