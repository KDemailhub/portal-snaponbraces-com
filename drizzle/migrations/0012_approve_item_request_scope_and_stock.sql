CREATE OR REPLACE FUNCTION public.approve_shop_item_request(_id uuid, _name text, _description text, _category_id uuid, _new_category_name text, _base_price numeric, _freight numeric, _kind text, _images text[], _admin_notes text, _visible_org_ids uuid[], _inventory_item_id uuid)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _cat uuid := _category_id; _prod uuid;
BEGIN
  IF NOT public.can_manage_catalogue(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  PERFORM 1 FROM public.shop_item_requests WHERE id = _id AND status = 'pending' AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'already_decided'; END IF;
  IF _visible_org_ids IS NOT NULL AND cardinality(_visible_org_ids) = 0 THEN RAISE EXCEPTION 'visibility_empty'; END IF;
  IF _inventory_item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.inventory_items WHERE id = _inventory_item_id AND org_id IS NULL) THEN
    RAISE EXCEPTION 'not_central_stock';
  END IF;
  IF _cat IS NULL AND coalesce(trim(_new_category_name),'') <> '' THEN
    SELECT id INTO _cat FROM public.product_categories WHERE lower(name) = lower(trim(_new_category_name)) LIMIT 1;
    IF _cat IS NULL THEN
      INSERT INTO public.product_categories(name, is_active) VALUES (trim(_new_category_name), true) RETURNING id INTO _cat;
    END IF;
  END IF;
  INSERT INTO public.products(name, description, category_id, kind, base_price, freight_per_unit, images, is_active, tax_rule, visible_org_ids)
  VALUES (_name, _description, _cat, _kind, _base_price, coalesce(_freight,0), coalesce(_images,'{}'), true,
          '{"mode":"exclusive","rates":[]}'::jsonb, _visible_org_ids)
  RETURNING id INTO _prod;
  IF _inventory_item_id IS NOT NULL THEN
    INSERT INTO public.product_variants(product_id, name, inventory_item_id, is_active, sort_order)
    VALUES (_prod, 'Standard', _inventory_item_id, true, 0);
  END IF;
  UPDATE public.shop_item_requests SET status='approved', admin_notes=_admin_notes, approved_product_id=_prod,
    reviewed_by=auth.uid(), reviewed_at=now() WHERE id=_id;
  RETURN _prod;
END $function$;
REVOKE ALL ON FUNCTION public.approve_shop_item_request(uuid,text,text,uuid,text,numeric,numeric,text,text[],text,uuid[],uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_shop_item_request(uuid,text,text,uuid,text,numeric,numeric,text,text[],text,uuid[],uuid) TO authenticated;