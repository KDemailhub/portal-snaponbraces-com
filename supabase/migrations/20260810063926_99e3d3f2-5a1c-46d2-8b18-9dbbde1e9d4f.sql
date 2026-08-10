CREATE TABLE IF NOT EXISTS public.document_counters (
  prefix TEXT NOT NULL,
  year INTEGER NOT NULL,
  last_value INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (prefix, year)
);
GRANT SELECT ON public.document_counters TO authenticated;
GRANT ALL ON public.document_counters TO service_role;
ALTER TABLE public.document_counters ENABLE ROW LEVEL SECURITY;
CREATE POLICY "counters readable by staff" ON public.document_counters FOR SELECT TO authenticated USING (true);

CREATE UNIQUE INDEX IF NOT EXISTS invoices_invoice_number_uniq
  ON public.invoices (invoice_number) WHERE invoice_number IS NOT NULL;

CREATE OR REPLACE FUNCTION public.next_document_number(_prefix TEXT, _year INTEGER DEFAULT NULL)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  y INTEGER := COALESCE(_year, EXTRACT(YEAR FROM now())::INTEGER);
  n INTEGER;
  seed INTEGER;
BEGIN
  SELECT COALESCE(MAX(NULLIF(regexp_replace(invoice_number, '^.*-', ''), '')::INTEGER), 0)
    INTO seed
    FROM public.invoices
   WHERE invoice_number LIKE _prefix || '-' || y::TEXT || '-%'
     AND invoice_number ~ ('^' || _prefix || '-' || y::TEXT || '-[0-9]+$');

  INSERT INTO public.document_counters (prefix, year, last_value)
  VALUES (_prefix, y, GREATEST(seed, 0) + 1)
  ON CONFLICT (prefix, year) DO UPDATE
    SET last_value = GREATEST(public.document_counters.last_value, EXCLUDED.last_value - 1) + 1,
        updated_at = now()
  RETURNING last_value INTO n;

  RETURN _prefix || '-' || y::TEXT || '-' || lpad(n::TEXT, 4, '0');
END;
$$;
REVOKE ALL ON FUNCTION public.next_document_number(TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.next_document_number(TEXT, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.decrement_inventory_stock(_item_id UUID, _qty NUMERIC)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_stock NUMERIC;
BEGIN
  UPDATE public.inventory_items
     SET current_stock = COALESCE(current_stock, 0) - COALESCE(_qty, 0)
   WHERE id = _item_id
  RETURNING current_stock INTO new_stock;
  RETURN new_stock;
END;
$$;
REVOKE ALL ON FUNCTION public.decrement_inventory_stock(UUID, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.decrement_inventory_stock(UUID, NUMERIC) TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.active_sessions (
  user_id UUID NOT NULL PRIMARY KEY,
  session_id TEXT NOT NULL,
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_agent TEXT
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.active_sessions TO authenticated;
GRANT ALL ON public.active_sessions TO service_role;
ALTER TABLE public.active_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own session row select" ON public.active_sessions FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "own session row insert" ON public.active_sessions FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "own session row update" ON public.active_sessions FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "own session row delete" ON public.active_sessions FOR DELETE TO authenticated USING (user_id = auth.uid());
ALTER PUBLICATION supabase_realtime ADD TABLE public.active_sessions;

ALTER TABLE public.patients
  ADD COLUMN IF NOT EXISTS legal_hold BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS legal_hold_reason TEXT,
  ADD COLUMN IF NOT EXISTS retention_until DATE;