CREATE TABLE public.stock_takes (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  label text NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'draft',
  created_by uuid,
  applied_by uuid,
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.stock_take_lines (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  stock_take_id uuid NOT NULL REFERENCES public.stock_takes(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  expected_qty numeric NOT NULL DEFAULT 0,
  counted_qty numeric,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (stock_take_id, item_id)
);

CREATE INDEX idx_stock_take_lines_take ON public.stock_take_lines(stock_take_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.stock_takes TO authenticated;
GRANT ALL ON public.stock_takes TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stock_take_lines TO authenticated;
GRANT ALL ON public.stock_take_lines TO service_role;

ALTER TABLE public.stock_takes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_take_lines ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.can_manage_stock_takes(_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user AND role::text IN ('admin','production','coordinator')
  )
$$;

CREATE POLICY "Staff can read stock takes" ON public.stock_takes
  FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY "Managers create stock takes" ON public.stock_takes
  FOR INSERT TO authenticated WITH CHECK (public.can_manage_stock_takes(auth.uid()));
CREATE POLICY "Managers update draft stock takes" ON public.stock_takes
  FOR UPDATE TO authenticated USING (public.can_manage_stock_takes(auth.uid()) AND status = 'draft')
  WITH CHECK (public.can_manage_stock_takes(auth.uid()));
CREATE POLICY "Managers delete draft stock takes" ON public.stock_takes
  FOR DELETE TO authenticated USING (public.can_manage_stock_takes(auth.uid()) AND status = 'draft');

CREATE POLICY "Staff can read stock take lines" ON public.stock_take_lines
  FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY "Managers write draft stock take lines" ON public.stock_take_lines
  FOR ALL TO authenticated
  USING (public.can_manage_stock_takes(auth.uid()) AND EXISTS (SELECT 1 FROM public.stock_takes t WHERE t.id = stock_take_id AND t.status = 'draft'))
  WITH CHECK (public.can_manage_stock_takes(auth.uid()) AND EXISTS (SELECT 1 FROM public.stock_takes t WHERE t.id = stock_take_id AND t.status = 'draft'));

CREATE TRIGGER update_stock_takes_updated_at BEFORE UPDATE ON public.stock_takes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_stock_take_lines_updated_at BEFORE UPDATE ON public.stock_take_lines
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.apply_stock_take(_take_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _take public.stock_takes;
  _line record;
  _delta numeric;
  _applied int := 0;
  _skipped int := 0;
BEGIN
  IF NOT public.can_manage_stock_takes(auth.uid()) THEN
    RAISE EXCEPTION 'Not permitted to apply stock takes';
  END IF;

  SELECT * INTO _take FROM public.stock_takes WHERE id = _take_id FOR UPDATE;
  IF _take.id IS NULL THEN RAISE EXCEPTION 'Stock take not found'; END IF;
  IF _take.status <> 'draft' THEN RAISE EXCEPTION 'Stock take already applied'; END IF;

  FOR _line IN
    SELECT l.*, i.current_stock, i.name FROM public.stock_take_lines l
    JOIN public.inventory_items i ON i.id = l.item_id
    WHERE l.stock_take_id = _take_id AND l.counted_qty IS NOT NULL
  LOOP
    _delta := _line.counted_qty - COALESCE(_line.current_stock, 0);
    IF _delta = 0 THEN
      _skipped := _skipped + 1;
      CONTINUE;
    END IF;
    INSERT INTO public.inventory_transactions (item_id, qty, transaction_type, notes, created_by)
    VALUES (
      _line.item_id,
      abs(_delta),
      CASE WHEN _delta > 0 THEN 'count_gain' ELSE 'count_loss' END,
      'Stock take "' || _take.label || '": expected ' || COALESCE(_line.current_stock,0) || ', counted ' || _line.counted_qty
        || COALESCE(' — ' || _line.reason, ''),
      auth.uid()
    );
    UPDATE public.inventory_items SET current_stock = _line.counted_qty WHERE id = _line.item_id;
    _applied := _applied + 1;
  END LOOP;

  UPDATE public.stock_takes
     SET status = 'applied', applied_by = auth.uid(), applied_at = now()
   WHERE id = _take_id;

  RETURN jsonb_build_object('corrections', _applied, 'matched', _skipped);
END;
$$;

REVOKE ALL ON FUNCTION public.apply_stock_take(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.apply_stock_take(uuid) TO authenticated;
