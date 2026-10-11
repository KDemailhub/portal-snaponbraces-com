CREATE OR REPLACE FUNCTION public.copy_org_prices(_from uuid, _to uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p int := 0; s int := 0;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') IS TRUE THEN RAISE EXCEPTION 'Only the app administrator can copy prices' USING ERRCODE = '42501'; END IF;
  IF _from = _to THEN RAISE EXCEPTION 'Choose a different organisation to copy from'; END IF;
  INSERT INTO public.org_procedure_prices (org_id, preset_id, unit_price, currency, is_active, notes, updated_by)
  SELECT _to, preset_id, unit_price, currency, true, 'Copied from another organisation', auth.uid()
  FROM public.org_procedure_prices WHERE org_id = _from AND is_active
  ON CONFLICT (org_id, preset_id) DO NOTHING;
  GET DIAGNOSTICS p = ROW_COUNT;
  INSERT INTO public.org_product_prices (org_id, product_id, variant_id, unit_price, is_active, notes, updated_by)
  SELECT _to, src.product_id, src.variant_id, src.unit_price, true, 'Copied from another organisation', auth.uid()
  FROM public.org_product_prices src WHERE src.org_id = _from AND src.is_active
    AND NOT EXISTS (SELECT 1 FROM public.org_product_prices d WHERE d.org_id = _to AND d.product_id = src.product_id AND d.variant_id IS NOT DISTINCT FROM src.variant_id);
  GET DIAGNOSTICS s = ROW_COUNT;
  RETURN jsonb_build_object('procedures', p, 'shop', s);
END $$;
REVOKE ALL ON FUNCTION public.copy_org_prices(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.copy_org_prices(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.seed_org_stock(_org uuid, _master_ids uuid[])
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int := 0;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') IS TRUE THEN RAISE EXCEPTION 'Only the app administrator can set up a stockroom' USING ERRCODE = '42501'; END IF;
  IF _org IS NULL THEN RAISE EXCEPTION 'Choose an organisation'; END IF;
  INSERT INTO public.inventory_items (name, category, unit, current_stock, min_stock, cost_per_unit, supplier, notes, org_id, master_item_id)
  SELECT m.name, m.category, m.unit, 0, m.min_stock, m.cost_per_unit, m.supplier, 'Set up from central list', _org, m.id
  FROM public.inventory_items m
  WHERE m.id = ANY(_master_ids) AND m.org_id IS NULL AND COALESCE(m.is_deleted,false) = false
    AND NOT EXISTS (SELECT 1 FROM public.inventory_items c WHERE c.org_id = _org AND c.master_item_id = m.id AND COALESCE(c.is_deleted,false) = false);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.seed_org_stock(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seed_org_stock(uuid, uuid[]) TO authenticated;