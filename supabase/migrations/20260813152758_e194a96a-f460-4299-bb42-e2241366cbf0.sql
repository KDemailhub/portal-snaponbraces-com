-- 1. Negative stock guard: inventory can never go below zero.
UPDATE public.inventory_items SET current_stock = 0 WHERE current_stock < 0;

ALTER TABLE public.inventory_items
  ADD CONSTRAINT inventory_items_current_stock_nonneg CHECK (current_stock >= 0);

CREATE OR REPLACE FUNCTION public.decrement_inventory_stock(_item_id uuid, _qty numeric)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _new numeric;
  _name text;
  _cur numeric;
BEGIN
  SELECT current_stock, name INTO _cur, _name
  FROM public.inventory_items WHERE id = _item_id FOR UPDATE;

  IF _cur IS NULL THEN
    RAISE EXCEPTION 'Inventory item not found';
  END IF;

  IF _qty IS NULL OR _qty < 0 THEN
    RAISE EXCEPTION 'Quantity must be zero or more';
  END IF;

  IF _cur - _qty < 0 THEN
    RAISE EXCEPTION 'Not enough stock for %: available %, requested %', _name, _cur, _qty;
  END IF;

  UPDATE public.inventory_items
     SET current_stock = _cur - _qty,
         updated_at = now()
   WHERE id = _item_id
  RETURNING current_stock INTO _new;

  RETURN _new;
END;
$$;

-- 2. Discard the 10 stale dead-lettered transactional emails (May-era wrong sender domain).
DELETE FROM pgmq.q_transactional_emails_dlq;