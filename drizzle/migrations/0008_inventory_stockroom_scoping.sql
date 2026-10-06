ALTER TABLE public.inventory_items
  ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.organisations(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS master_item_id uuid REFERENCES public.inventory_items(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
COMMENT ON COLUMN public.inventory_items.org_id IS 'Stockroom owner: NULL = central lab, otherwise the clinic/lab organisation.';
COMMENT ON COLUMN public.inventory_items.master_item_id IS 'Central catalogue item this stockroom row stocks; procedure BOMs reference the master.';
ALTER TABLE public.inventory_transactions
  ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.organisations(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS procedure_record_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS inventory_items_org_master_uq
  ON public.inventory_items(org_id, master_item_id) WHERE master_item_id IS NOT NULL AND is_deleted IS NOT TRUE;
CREATE INDEX IF NOT EXISTS inventory_items_org_idx ON public.inventory_items(org_id);
CREATE INDEX IF NOT EXISTS inventory_tx_org_idx ON public.inventory_transactions(org_id);

CREATE OR REPLACE FUNCTION public.inventory_tx_set_org() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  SELECT org_id INTO NEW.org_id FROM public.inventory_items WHERE id = NEW.item_id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_inventory_tx_set_org ON public.inventory_transactions;
CREATE TRIGGER trg_inventory_tx_set_org BEFORE INSERT OR UPDATE OF item_id ON public.inventory_transactions
  FOR EACH ROW EXECUTE FUNCTION public.inventory_tx_set_org();

CREATE OR REPLACE FUNCTION public.inventory_items_validate() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.master_item_id IS NOT NULL THEN
    IF NEW.org_id IS NULL THEN RAISE EXCEPTION 'Only clinic stockroom items link to a central item'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.inventory_items m WHERE m.id = NEW.master_item_id AND m.org_id IS NULL) THEN
      RAISE EXCEPTION 'Linked item must be a central catalogue item';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.org_id IS DISTINCT FROM OLD.org_id AND auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Only an administrator can move an item between stockrooms';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_inventory_items_validate ON public.inventory_items;
CREATE TRIGGER trg_inventory_items_validate BEFORE INSERT OR UPDATE ON public.inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.inventory_items_validate();

CREATE OR REPLACE FUNCTION public.can_use_inventory(_user uuid, _org uuid, _action text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN _user IS NULL THEN false
    WHEN public.has_role(_user,'admin') THEN true
    WHEN _org IS NULL THEN
      NOT public.is_client_org_member(_user) AND (
        CASE WHEN _action = 'view' THEN
          public.has_role(_user,'production') OR public.has_role(_user,'coordinator') OR public.has_role(_user,'dispatch')
          OR public.has_role(_user,'accounts') OR public.has_role(_user,'designer') OR public.has_role(_user,'sales')
        ELSE public.has_role(_user,'production') OR public.has_role(_user,'coordinator') END)
    ELSE _org = ANY(public.user_org_ids(_user)) AND public.has_permission(_user,'inventory',_action,NULL,_org) IS TRUE
  END
$$;
GRANT EXECUTE ON FUNCTION public.can_use_inventory(uuid,uuid,text) TO authenticated;

DROP POLICY IF EXISTS "Staff read inventory" ON public.inventory_items;
CREATE POLICY "Stockroom read inventory" ON public.inventory_items FOR SELECT TO authenticated
  USING (public.can_use_inventory(auth.uid(), org_id, 'view'));
CREATE POLICY "Clinic stockroom create items" ON public.inventory_items FOR INSERT TO authenticated
  WITH CHECK (org_id IS NOT NULL AND public.can_use_inventory(auth.uid(), org_id, 'create'));
CREATE POLICY "Clinic stockroom edit items" ON public.inventory_items FOR UPDATE TO authenticated
  USING (org_id IS NOT NULL AND public.can_use_inventory(auth.uid(), org_id, 'edit'))
  WITH CHECK (org_id IS NOT NULL AND public.can_use_inventory(auth.uid(), org_id, 'edit'));

DROP POLICY IF EXISTS "Staff read transactions" ON public.inventory_transactions;
DROP POLICY IF EXISTS "Production staff can insert transactions" ON public.inventory_transactions;
CREATE POLICY "Stockroom read transactions" ON public.inventory_transactions FOR SELECT TO authenticated
  USING (CASE WHEN org_id IS NULL
    THEN public.has_role(auth.uid(),'production') OR public.has_role(auth.uid(),'coordinator') OR public.has_role(auth.uid(),'accounts')
    ELSE public.can_use_inventory(auth.uid(), org_id, 'view') END);
CREATE POLICY "Stockroom record transactions" ON public.inventory_transactions FOR INSERT TO authenticated
  WITH CHECK (public.can_use_inventory(auth.uid(), org_id, 'edit'));

CREATE OR REPLACE FUNCTION public.auto_consume_inventory_on_job_completion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_completed boolean; v_was_done boolean; v_row RECORD;
BEGIN
  v_completed := COALESCE(NEW.status, '') = 'completed' OR COALESCE(NEW.current_stage, '') IN ('completed','dispatched','delivered');
  IF NOT v_completed THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    v_was_done := COALESCE(OLD.status,'') = 'completed' OR COALESCE(OLD.current_stage,'') IN ('completed','dispatched','delivered');
    IF v_was_done THEN RETURN NEW; END IF;
  END IF;
  IF NEW.case_request_id IS NULL THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.inventory_transactions WHERE job_id = NEW.id) THEN RETURN NEW; END IF;
  FOR v_row IN
    SELECT cri.inventory_item_id, cri.qty FROM public.case_request_items cri
      JOIN public.inventory_items i ON i.id = cri.inventory_item_id AND i.org_id IS NULL
     WHERE cri.case_request_id = NEW.case_request_id AND cri.qty > 0
  LOOP
    INSERT INTO public.inventory_transactions (item_id, job_id, qty, transaction_type, notes, created_by)
    VALUES (v_row.inventory_item_id, NEW.id, v_row.qty, 'use',
            'Auto: job ' || COALESCE(NEW.display_id, NEW.id::text) || ' completion', NEW.created_by);
    UPDATE public.inventory_items SET current_stock = COALESCE(current_stock, 0) - v_row.qty WHERE id = v_row.inventory_item_id;
  END LOOP;
  RETURN NEW;
END; $function$;

CREATE OR REPLACE FUNCTION public.auto_deduct_inventory_on_procedure() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE bom jsonb; line jsonb; v_master uuid; v_target uuid; v_qty numeric; v_org uuid;
BEGIN
  IF NEW.status IS DISTINCT FROM 'completed' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'completed' THEN RETURN NEW; END IF;
  IF NEW.preset_id IS NULL THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.inventory_transactions WHERE procedure_record_id = NEW.id) THEN RETURN NEW; END IF;
  SELECT (mappings->'bom') INTO bom FROM public.presets WHERE id = NEW.preset_id;
  IF bom IS NULL OR jsonb_typeof(bom) <> 'array' THEN RETURN NEW; END IF;
  SELECT se.org_id INTO v_org FROM public.patients p JOIN public.settings_entities se ON se.id = p.clinic_id WHERE p.id = NEW.patient_id;
  FOR line IN SELECT * FROM jsonb_array_elements(bom) LOOP
    BEGIN
      v_master := NULLIF(line->>'inventory_item_id','')::uuid;
      v_qty := COALESCE((line->>'qty')::numeric, 0);
    EXCEPTION WHEN OTHERS THEN CONTINUE; END;
    IF v_master IS NULL OR v_qty <= 0 THEN CONTINUE; END IF;
    v_target := NULL;
    IF v_org IS NULL THEN
      SELECT id INTO v_target FROM public.inventory_items WHERE id = v_master AND org_id IS NULL AND is_deleted IS NOT TRUE;
    ELSE
      SELECT id INTO v_target FROM public.inventory_items
       WHERE org_id = v_org AND (master_item_id = v_master OR id = v_master) AND is_deleted IS NOT TRUE LIMIT 1;
    END IF;
    IF v_target IS NULL THEN CONTINUE; END IF;
    INSERT INTO public.inventory_transactions (item_id, qty, transaction_type, notes, created_by, procedure_record_id)
    VALUES (v_target, v_qty, 'consume', 'Auto-deducted on procedure complete (' || COALESCE(NEW.procedure_name,'') || ')',
            NEW.completed_by, NEW.id);
    UPDATE public.inventory_items SET current_stock = COALESCE(current_stock,0) - v_qty WHERE id = v_target;
  END LOOP;
  RETURN NEW;
END; $function$;

CREATE OR REPLACE FUNCTION public.emit_inventory_low_stock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.min_stock IS NOT NULL AND NEW.current_stock IS NOT NULL
     AND NEW.current_stock < NEW.min_stock
     AND (OLD.current_stock IS NULL OR OLD.current_stock >= COALESCE(OLD.min_stock, 0)) THEN
    PERFORM public.emit_event('inventory.low_stock','inventory_item', NEW.id, NULL,
      jsonb_build_object('item_name', NEW.name, 'current_stock', NEW.current_stock,
        'min_stock', NEW.min_stock, 'unit', NEW.unit, 'org_id', NEW.org_id, 'master_item_id', NEW.master_item_id), NULL);
  END IF;
  RETURN NEW;
END; $function$;