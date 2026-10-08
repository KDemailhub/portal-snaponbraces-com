CREATE TABLE public.shop_order_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  estimate_id uuid NOT NULL UNIQUE REFERENCES public.invoices(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organisations(id),
  received_by uuid NOT NULL,
  lines_received integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.shop_order_receipts TO authenticated;
GRANT ALL ON public.shop_order_receipts TO service_role;
ALTER TABLE public.shop_order_receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read own or stockroom shop receipts" ON public.shop_order_receipts FOR SELECT TO authenticated
USING (received_by = auth.uid() OR public.can_use_inventory(auth.uid(), org_id, 'view'));

CREATE OR REPLACE FUNCTION public.receive_shop_order(_estimate uuid, _org uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  _uid uuid := auth.uid(); _est record; _line jsonb; _central record; _local uuid; _qty numeric; _n integer := 0;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not_signed_in'; END IF;
  SELECT * INTO _est FROM public.invoices WHERE id = _estimate AND type = 'estimate' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found'; END IF;
  IF _est.primary_user_id IS DISTINCT FROM _uid AND NOT public.has_role(_uid,'admin') THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF _est.status <> 'approved' THEN RAISE EXCEPTION 'order_not_approved'; END IF;
  IF NOT public.can_use_inventory(_uid, _org, 'create') THEN RAISE EXCEPTION 'no_stockroom_access'; END IF;
  IF EXISTS (SELECT 1 FROM public.shop_order_receipts WHERE estimate_id = _estimate) THEN RAISE EXCEPTION 'already_received'; END IF;

  FOR _line IN SELECT * FROM jsonb_array_elements(COALESCE(_est.items,'[]'::jsonb)) LOOP
    CONTINUE WHEN COALESCE((_line->>'optional')::boolean,false) AND COALESCE((_line->>'selected')::boolean,true) = false;
    _qty := GREATEST(COALESCE(NULLIF(_line->>'qty','')::numeric,0),0);
    CONTINUE WHEN _qty = 0 OR NULLIF(_line->>'variant_id','') IS NULL;
    SELECT i.* INTO _central FROM public.product_variants v JOIN public.inventory_items i ON i.id = v.inventory_item_id
      WHERE v.id = (_line->>'variant_id')::uuid AND i.org_id IS NULL AND COALESCE(i.is_deleted,false) = false;
    CONTINUE WHEN NOT FOUND;
    SELECT id INTO _local FROM public.inventory_items WHERE org_id = _org AND master_item_id = _central.id AND COALESCE(is_deleted,false)=false;
    IF _local IS NULL THEN
      INSERT INTO public.inventory_items(name, category, unit, current_stock, min_stock, cost_per_unit, supplier, org_id, master_item_id)
      VALUES (_central.name, _central.category, _central.unit, 0, 0, _central.cost_per_unit, 'Snapon Braces Shop', _org, _central.id)
      RETURNING id INTO _local;
    END IF;
    INSERT INTO public.inventory_transactions(item_id, qty, transaction_type, notes, created_by)
      VALUES (_local, _qty, 'restock', 'Received from shop order ' || COALESCE(_est.invoice_number,''), _uid);
    UPDATE public.inventory_items SET current_stock = COALESCE(current_stock,0) + _qty, updated_at = now() WHERE id = _local;
    _n := _n + 1; _local := NULL;
  END LOOP;

  INSERT INTO public.shop_order_receipts(estimate_id, org_id, received_by, lines_received) VALUES (_estimate, _org, _uid, _n);
  RETURN _n;
END $$;
REVOKE ALL ON FUNCTION public.receive_shop_order(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_shop_order(uuid,uuid) TO authenticated;