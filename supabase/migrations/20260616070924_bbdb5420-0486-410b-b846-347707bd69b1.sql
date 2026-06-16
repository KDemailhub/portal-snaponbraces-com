
CREATE OR REPLACE FUNCTION public.auto_deduct_inventory_on_procedure()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  bom jsonb;
  line jsonb;
  v_item_id uuid;
  v_qty numeric;
BEGIN
  -- Only fire on transition into 'completed'
  IF NEW.status IS DISTINCT FROM 'completed' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'completed' THEN RETURN NEW; END IF;
  IF NEW.preset_id IS NULL THEN RETURN NEW; END IF;

  SELECT (mappings->'bom') INTO bom FROM public.presets WHERE id = NEW.preset_id;
  IF bom IS NULL OR jsonb_typeof(bom) <> 'array' THEN RETURN NEW; END IF;

  FOR line IN SELECT * FROM jsonb_array_elements(bom) LOOP
    BEGIN
      v_item_id := NULLIF(line->>'inventory_item_id','')::uuid;
      v_qty := COALESCE((line->>'qty')::numeric, 0);
    EXCEPTION WHEN OTHERS THEN
      CONTINUE;
    END;
    IF v_item_id IS NULL OR v_qty <= 0 THEN CONTINUE; END IF;

    INSERT INTO public.inventory_transactions (item_id, qty, transaction_type, notes, created_by)
    VALUES (v_item_id, -v_qty, 'consume',
            'Auto-deducted on procedure complete (' || COALESCE(NEW.procedure_name,'') || ')',
            NEW.completed_by);

    UPDATE public.inventory_items
       SET current_stock = current_stock - v_qty
     WHERE id = v_item_id;
  END LOOP;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.auto_deduct_inventory_on_procedure() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_deduct_inventory_on_procedure() TO service_role;

DROP TRIGGER IF EXISTS trg_auto_deduct_inventory ON public.procedure_records;
CREATE TRIGGER trg_auto_deduct_inventory
  AFTER INSERT OR UPDATE OF status ON public.procedure_records
  FOR EACH ROW
  EXECUTE FUNCTION public.auto_deduct_inventory_on_procedure();
